import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/**
 * RaktSetu: Blood Donor and Emergency Availability Portal
 * Enterprise Multi-Threaded Embedded Java Database & REST API Server
 * Compatible with Java 17+ and Java 25 LTS. Zero external JAR dependencies.
 */
public class BloodBankServer {

    private static final int PORT = 8080;
    private static final int MAX_RECORD_BYTES = 64 * 1024;
    private static final int MAX_DB_SYNC_BYTES = 5 * 1024 * 1024;
    private static final int MAX_JSON_DEPTH = 64;
    private static final int PBKDF2_ITERATIONS = 600_000;
    private static final int LOGIN_MAX_FAILURES = 5;
    private static final long LOGIN_WINDOW_MS = 5 * 60 * 1000L;
    private static final long LOGIN_LOCKOUT_MS = 60 * 1000L;
    private static final File BASE_DIR = resolveBaseDir();
    private static final String DB_FILE = new File(BASE_DIR, "database" + File.separator + "db_store.json").getPath();
    private static final Object DB_LOCK = new Object();
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Set<String> VALID_BLOOD_GROUPS = Set.of("A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-");
    private static final Set<String> VALID_COMPONENTS = Set.of("wholeBlood", "prbc", "platelets", "plasma");

    private static File resolveBaseDir() {
        File current = new File(".");
        if (new File(current, "database" + File.separator + "db_store.json").exists()) {
            return current;
        }
        File sub = new File("blood-donor-portal");
        if (new File(sub, "database" + File.separator + "db_store.json").exists()) {
            return sub;
        }
        try {
            File codeSource = new File(BloodBankServer.class.getProtectionDomain().getCodeSource().getLocation().toURI());
            if (codeSource.isDirectory()) {
                if (new File(codeSource, "database" + File.separator + "db_store.json").exists()) return codeSource;
            } else if (codeSource.getParentFile() != null) {
                File p = codeSource.getParentFile();
                if (new File(p, "database" + File.separator + "db_store.json").exists()) return p;
            }
        } catch (Exception ignored) {
        }
        return current;
    }

    // In-memory active session store: Token -> SessionUser
    private static final Map<String, SessionUser> ACTIVE_SESSIONS = new ConcurrentHashMap<>();
    private static final Map<String, LoginFailureState> LOGIN_FAILURES = new ConcurrentHashMap<>();

    private static final class LoginFailureState {
        int count;
        long windowStartMs;
        long lockedUntilMs;
    }

    public static class SessionUser {
        public final String userId;
        public final String username;
        public final String role; // "admin", "hospital_staff", "donor"
        public final String fullName;
        public final String hospitalId;
        public final String donorId;
        public final long expiresAt;

        public SessionUser(String userId, String username, String role, String fullName, String hospitalId, String donorId, long expiresAt) {
            this.userId = userId;
            this.username = username;
            this.role = role;
            this.fullName = fullName;
            this.hospitalId = hospitalId;
            this.donorId = donorId;
            this.expiresAt = expiresAt;
        }

        public boolean isExpired() {
            return System.currentTimeMillis() > expiresAt;
        }
    }

    public static void main(String[] args) throws IOException {
        initializeDatabaseFile();

        HttpServer server = HttpServer.create(
                new InetSocketAddress(java.net.InetAddress.getByName("127.0.0.1"), PORT), 0);
        System.out.println("==================================================================");
        System.out.println("RaktSetu: Blood Donor & Emergency Availability Database Server");
        System.out.println("Status: ONLINE (Multi-Threaded REST Engine)");
        System.out.println("Local Web Portal:  http://localhost:" + PORT);
        System.out.println("REST API Endpoint: http://localhost:" + PORT + "/api");
        System.out.println("Database Store:    " + new File(DB_FILE).getAbsolutePath());
        System.out.println("==================================================================");

        // Core Endpoints
        server.createContext("/api/health", new HealthHandler());
        server.createContext("/api/stats", new StatsHandler());
        server.createContext("/api/db", new DatabaseHandler());
        server.createContext("/api/donors", new DonorsHandler());
        server.createContext("/api/donors/manage", new DonorManageHandler());
        server.createContext("/api/donors/manage/resolve", new DonorDataRequestResolutionHandler());
        server.createContext("/api/donors/review", new DonorReviewHandler());
        server.createContext("/api/requests", new RequestsHandler());
        server.createContext("/api/requests/resolve", new RequestResolveHandler());
        server.createContext("/api/hospitals/stock", new HospitalStockHandler());
        server.createContext("/api/camps/book", new CampBookingHandler());
        server.createContext("/api/schema", new SchemaHandler());

        // Authentication Endpoints
        server.createContext("/api/auth/login", new AuthLoginHandler());
        server.createContext("/api/auth/register", new AuthRegisterHandler());
        server.createContext("/api/auth/me", new AuthMeHandler());
        server.createContext("/api/auth/logout", new AuthLogoutHandler());

        // Audit Trail Endpoint
        server.createContext("/api/audit", new AuditHandler());

        // Static Files Handler (serves index.html, css, js, etc.)
        server.createContext("/", new StaticFileHandler());

        ExecutorService executor = Executors.newFixedThreadPool(12);
        server.setExecutor(executor);
        Runtime.getRuntime().addShutdownHook(new Thread(() -> {
            server.stop(1);
            executor.shutdownNow();
        }, "raktsetu-shutdown"));
        server.start();
    }

    // =====================================================================
    // DATABASE INITIALIZATION & ATOMIC STORE HELPERS
    // =====================================================================
    private static void initializeDatabaseFile() {
        synchronized (DB_LOCK) {
            try {
                File dbDir = new File(BASE_DIR, "database");
                if (!dbDir.exists()) dbDir.mkdirs();

                File db = new File(DB_FILE);
                if (!db.exists()) {
                    Map<String, Object> initial = new LinkedHashMap<>();
                    initial.put("users", new ArrayList<>());
                    initial.put("bloodGroups", List.of("A+", "A-", "B+", "B-", "AB+", "AB-", "O+", "O-"));
                    initial.put("components", List.of("Whole Blood", "Packed Red Cells (PRBC)", "Platelets", "Fresh Frozen Plasma (FFP)"));
                    initial.put("compatibility", new LinkedHashMap<>());
                    initial.put("hospitals", new ArrayList<>());
                    initial.put("emergencyRequests", new ArrayList<>());
                    initial.put("donors", new ArrayList<>());
                    initial.put("camps", new ArrayList<>());
                    initial.put("campBookings", new ArrayList<>());
                    initial.put("donorDataRequests", new ArrayList<>());
                    writeStore(initial);
                    System.out.println("[Database] Created an empty local store because none existed.");
                }
                if (db.length() == 0) {
                    System.out.println("[Database] ERROR: db_store.json is empty. It was left untouched; restore a valid database file.");
                    return;
                }

                Map<String, Object> store = readStore();
                List<Object> users = asList(store.get("users"));

                if (users == null || users.isEmpty()) {
                    System.out.println("[Database] Initializing default authentication accounts in db_store.json...");
                    List<Object> seedUsers = new ArrayList<>();
                    seedUsers.add(createSeedUser("USR-ADM-01", "admin", "Admin@123", "admin", "Chief Medical Administrator", null, null));
                    seedUsers.add(createSeedUser("USR-STF-01", "apex.staff", "Apex@123", "hospital_staff", "Dr. A. K. Sen (City Apex Hospital)", "hosp-1", null));
                    seedUsers.add(createSeedUser("USR-DNR-01", "rahul.donor", "Rahul@123", "donor", "Rahul Sharma", null, "DNR-801"));

                    Map<String, Object> updated = new LinkedHashMap<>(store);
                    updated.put("users", seedUsers);
                    writeStore(updated);
                }

                System.out.println("[Database] Verified persistent store: " + db.length() + " bytes.");
            } catch (Exception e) {
                System.err.println("[Database Init Error] " + e.getMessage());
            }
        }
    }

    private static Map<String, Object> createSeedUser(String id, String username, String password, String role, String fullName, String hospitalId, String donorId) {
        String salt = generateSalt();
        String hash = hashPassword(password, salt);
        Map<String, Object> u = new LinkedHashMap<>();
        u.put("id", id);
        u.put("username", username);
        u.put("passwordHash", hash);
        u.put("salt", salt);
        u.put("role", role);
        if (hospitalId != null) u.put("hospitalId", hospitalId);
        if (donorId != null) u.put("donorId", donorId);
        u.put("fullName", fullName);
        u.put("createdAt", Instant.now().toString());
        return u;
    }

    public static String readDbContent(File file) throws IOException {
        String content = Files.readString(file.toPath(), StandardCharsets.UTF_8);
        if (content.startsWith("\uFEFF")) {
            content = content.substring(1);
        }
        return content.trim();
    }

    private static Map<String, Object> readStore() throws IOException {
        File file = new File(DB_FILE);
        if (!file.exists() || file.length() == 0) {
            throw new IOException("Database store not found or empty");
        }
        String raw = readDbContent(file);
        Object parsed = JsonCodec.parse(raw);
        Map<String, Object> map = asMap(parsed);
        if (map == null) {
            throw new IOException("Database store root must be a JSON object");
        }
        return map;
    }

    private static void writeStore(Map<String, Object> store) throws IOException {
        File target = new File(DB_FILE);
        File parent = target.getParentFile();
        if (parent != null && !parent.exists()) parent.mkdirs();

        File tmp = new File(target.getPath() + ".tmp");
        String serialized = JsonCodec.stringifyPretty(store) + "\n";
        Files.writeString(tmp.toPath(), serialized, StandardCharsets.UTF_8);

        try {
            Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (AtomicMoveNotSupportedException ex) {
            Files.move(tmp.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING);
        }
    }

    private static List<Object> ensureList(Map<String, Object> store, String key) {
        List<Object> list = asList(store.get(key));
        if (list == null) {
            list = new ArrayList<>();
            store.put(key, list);
        }
        return list;
    }

    private static String generateUniqueId(String prefix, List<Object> existing) {
        Set<String> ids = ConcurrentHashMap.newKeySet();
        for (Object item : existing) {
            Map<String, Object> m = asMap(item);
            if (m != null) {
                String id = asString(m.get("id"));
                if (id != null) ids.add(id);
            }
        }
        for (int i = 0; i < 100; i++) {
            String candidate = prefix + (100 + RANDOM.nextInt(900));
            if (!ids.contains(candidate)) return candidate;
        }
        String candidate;
        do {
            candidate = prefix + UUID.randomUUID().toString().replace("-", "").substring(0, 12).toUpperCase(LocaleRoot());
        } while (ids.contains(candidate));
        return candidate;
    }

    // =====================================================================
    // CRYPTOGRAPHY, AUTH & PRIVACY UTILITIES
    // =====================================================================
    public static String generateSalt() {
        byte[] salt = new byte[16];
        RANDOM.nextBytes(salt);
        return HexFormat.of().formatHex(salt);
    }

    public static String hashPassword(String password, String salt) {
        return hashPasswordPbkdf2(password, salt, PBKDF2_ITERATIONS);
    }

    private static String hashPasswordPbkdf2(String password, String salt, int iterations) {
        PBEKeySpec spec = null;
        try {
            spec = new PBEKeySpec(password.toCharArray(), salt.getBytes(StandardCharsets.UTF_8), iterations, 256);
            SecretKeyFactory factory = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256");
            byte[] derived = factory.generateSecret(spec).getEncoded();
            return "pbkdf2$" + iterations + "$" + HexFormat.of().formatHex(derived);
        } catch (Exception e) {
            throw new RuntimeException("PBKDF2WithHmacSHA256 unavailable", e);
        } finally {
            if (spec != null) spec.clearPassword();
        }
    }

    private static String hashLegacySha256(String password, String salt) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            md.update(salt.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(md.digest(password.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception e) {
            throw new RuntimeException("SHA-256 algorithm missing", e);
        }
    }

    private static boolean verifyPassword(String password, String salt, String storedHash) {
        if (password == null || salt == null || storedHash == null) return false;
        if (!storedHash.startsWith("pbkdf2$")) {
            return constantTimeHexEquals(hashLegacySha256(password, salt), storedHash);
        }
        String[] parts = storedHash.split("\\$", -1);
        if (parts.length != 3 || !parts[0].equals("pbkdf2")) return false;
        try {
            int iterations = Integer.parseInt(parts[1]);
            if (iterations < 10_000 || iterations > 1_000_000 || !parts[2].matches("[0-9a-fA-F]{64}")) return false;
            String candidate = hashPasswordPbkdf2(password, salt, iterations);
            return constantTimeHexEquals(candidate, storedHash);
        } catch (NumberFormatException ex) {
            return false;
        }
    }

    private static boolean constantTimeHexEquals(String a, String b) {
        if (a == null || b == null) return false;
        return MessageDigest.isEqual(
                a.toLowerCase(LocaleRoot()).getBytes(StandardCharsets.UTF_8),
                b.toLowerCase(LocaleRoot()).getBytes(StandardCharsets.UTF_8)
        );
    }

    private static java.util.Locale LocaleRoot() {
        return java.util.Locale.ROOT;
    }

    public static String generateToken() {
        byte[] bytes = new byte[24];
        RANDOM.nextBytes(bytes);
        return "tok_" + HexFormat.of().formatHex(bytes);
    }

    public static SessionUser authenticateRequest(HttpExchange exchange) {
        String authHeader = exchange.getRequestHeaders().getFirst("Authorization");
        if (authHeader == null || !authHeader.startsWith("Bearer ")) {
            return null;
        }
        String token = authHeader.substring(7).trim();
        SessionUser user = ACTIVE_SESSIONS.get(token);
        if (user == null || user.isExpired()) {
            if (user != null) ACTIVE_SESSIONS.remove(token);
            return null;
        }
        return user;
    }

    private static boolean isPrivileged(SessionUser user) {
        return user != null && ("admin".equals(user.role) || "hospital_staff".equals(user.role));
    }

    private static boolean isAdmin(SessionUser user) {
        return user != null && "admin".equals(user.role);
    }

    private static boolean canAccessHospital(SessionUser user, String targetHospitalId) {
        if (user == null) return false;
        if (isAdmin(user)) return true;
        return "hospital_staff".equals(user.role)
                && !isBlank(user.hospitalId)
                && !isBlank(targetHospitalId)
                && user.hospitalId.trim().equals(targetHospitalId.trim());
    }

    private static String normalizeHospitalLabel(String name) {
        if (name == null) return "";
        return name.toLowerCase(LocaleRoot())
                .replace("&", " ")
                .replaceAll("[^a-z0-9\\s]", " ")
                .replaceAll("\\s+", " ")
                .trim();
    }

    private static String resolveRequestHospitalId(Map<String, Object> request, List<Object> hospitals) {
        if (request == null) return null;
        String explicitId = asString(request.get("hospitalId"));
        if (!isBlank(explicitId)) return explicitId.trim();
        String requestName = normalizeHospitalLabel(asString(request.get("hospitalName")));
        if (requestName.isEmpty() || hospitals == null) return null;

        List<String> exactMatches = new ArrayList<>();
        List<String> uniqueCoreMatches = new ArrayList<>();
        for (Object item : hospitals) {
            Map<String, Object> hospital = asMap(item);
            if (hospital == null) continue;
            String hospitalId = asString(hospital.get("id"));
            String hospitalName = normalizeHospitalLabel(asString(hospital.get("name")));
            if (isBlank(hospitalId) || hospitalName.isEmpty()) continue;
            if (hospitalName.equals(requestName)) {
                exactMatches.add(hospitalId.trim());
            } else if (requestName.length() >= 8
                    && (hospitalName.startsWith(requestName + " ") || requestName.startsWith(hospitalName + " "))) {
                uniqueCoreMatches.add(hospitalId.trim());
            }
        }
        if (exactMatches.size() == 1) return exactMatches.get(0);
        if (exactMatches.isEmpty() && uniqueCoreMatches.size() == 1) return uniqueCoreMatches.get(0);
        return null;
    }

    private static String loginThrottleKey(String prefix, String value) {
        return prefix + ":" + (value == null ? "" : value.trim().toLowerCase(LocaleRoot()));
    }

    private static String getClientIp(HttpExchange exchange) {
        try {
            if (exchange.getRemoteAddress() != null && exchange.getRemoteAddress().getAddress() != null) {
                return exchange.getRemoteAddress().getAddress().getHostAddress();
            }
        } catch (Exception ignored) {
        }
        return "unknown";
    }

    private static boolean isLoginBlocked(String key) {
        LoginFailureState state = LOGIN_FAILURES.get(key);
        if (state == null) return false;
        long now = System.currentTimeMillis();
        synchronized (state) {
            return state.lockedUntilMs > now;
        }
    }

    private static void recordLoginFailure(String key) {
        long now = System.currentTimeMillis();
        if (LOGIN_FAILURES.size() > 10_000) {
            LOGIN_FAILURES.entrySet().removeIf(entry -> {
                LoginFailureState old = entry.getValue();
                synchronized (old) {
                    return old.lockedUntilMs <= now && old.windowStartMs + LOGIN_WINDOW_MS + LOGIN_LOCKOUT_MS < now;
                }
            });
        }
        LoginFailureState state = LOGIN_FAILURES.computeIfAbsent(key, ignored -> new LoginFailureState());
        synchronized (state) {
            if (state.windowStartMs == 0 || now - state.windowStartMs > LOGIN_WINDOW_MS) {
                state.windowStartMs = now;
                state.count = 0;
                state.lockedUntilMs = 0;
            }
            state.count++;
            if (state.count >= LOGIN_MAX_FAILURES) state.lockedUntilMs = now + LOGIN_LOCKOUT_MS;
        }
    }

    private static void clearLoginFailures(String key) {
        LOGIN_FAILURES.remove(key);
    }

    private static String normalizePhone(String phone) {
        if (phone == null) return "";
        return phone.replaceAll("\\D", "");
    }

    private static List<Object> sanitizeCampList(List<Object> camps, boolean privileged) {
        List<Object> out = new ArrayList<>();
        if (camps == null) return out;
        for (Object item : camps) {
            Map<String, Object> camp = asMap(item);
            if (camp == null) continue;
            Map<String, Object> copy = new LinkedHashMap<>(camp);
            if (!privileged) {
                copy.remove("bookings");
                copy.remove("campBookings");
            }
            out.add(copy);
        }
        return out;
    }

    private static Map<String, Object> sanitizeDonorRecord(Map<String, Object> donor, boolean privileged, boolean isOwner) {
        Map<String, Object> copy = new LinkedHashMap<>(donor);
        if (privileged || isOwner) {
            return copy;
        }
        boolean verified = asBool(copy.get("verified"), false);
        boolean readyCall = asBool(copy.get("readyForEmergencyCall"), false);
        boolean available = "Available".equals(asString(copy.get("status")));
        copy.remove("email");
        if (!(verified && available && readyCall)) {
            copy.remove("phone");
        }
        return copy;
    }

    private static List<Object> sanitizeDonorList(List<Object> donors, SessionUser user) {
        List<Object> out = new ArrayList<>();
        if (donors == null) return out;
        boolean privileged = isPrivileged(user);
        for (Object item : donors) {
            Map<String, Object> d = asMap(item);
            if (d == null) continue;
            boolean consented = asBool(d.get("publicListingConsent"), false);
            boolean isOwner = user != null && user.donorId != null && user.donorId.equals(asString(d.get("id")));
            if (privileged || consented || isOwner) {
                out.add(sanitizeDonorRecord(d, privileged, isOwner));
            }
        }
        return out;
    }

    private static Map<String, Object> buildSafeDbView(Map<String, Object> fullStore, SessionUser user) {
        Map<String, Object> safe = new LinkedHashMap<>();
        boolean privileged = isPrivileged(user);
        if (fullStore.containsKey("bloodGroups")) safe.put("bloodGroups", fullStore.get("bloodGroups"));
        if (fullStore.containsKey("components")) safe.put("components", fullStore.get("components"));
        if (fullStore.containsKey("compatibility")) safe.put("compatibility", fullStore.get("compatibility"));
        if (fullStore.containsKey("hospitals")) safe.put("hospitals", fullStore.get("hospitals"));
        if (fullStore.containsKey("emergencyRequests")) safe.put("emergencyRequests", fullStore.get("emergencyRequests"));
        safe.put("donors", sanitizeDonorList(asList(fullStore.get("donors")), user));
        if (fullStore.containsKey("camps")) {
            safe.put("camps", sanitizeCampList(asList(fullStore.get("camps")), privileged));
        }
        if (isAdmin(user) && fullStore.containsKey("donorDataRequests")) {
            safe.put("donorDataRequests", fullStore.get("donorDataRequests"));
        } else {
            safe.put("donorDataRequests", new ArrayList<>());
        }
        // SECURITY: Never include "users" (credentials / password hashes / salts) in DB payloads.
        return safe;
    }

    private static Map<String, Object> userToSafeJson(String id, String username, String role, String fullName, String hospitalId, String donorId) {
        Map<String, Object> u = new LinkedHashMap<>();
        u.put("id", id);
        u.put("username", username);
        u.put("role", role);
        u.put("fullName", fullName != null ? fullName : username);
        u.put("hospitalId", hospitalId);
        u.put("donorId", donorId);
        return u;
    }

    // =====================================================================
    // API HANDLERS
    // =====================================================================

    // 1. Health Check Endpoint (/api/health)
    static class HealthHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;

            File file = new File(DB_FILE);
            boolean dbReady = file.exists() && file.length() > 0;

            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("status", "UP");
            resp.put("database", dbReady ? "Connected" : "Missing");
            resp.put("storage", "Local JSON Persistence");
            resp.put("activeSessions", ACTIVE_SESSIONS.size());
            resp.put("dbFileExists", dbReady);
            resp.put("dbSizeBytes", dbReady ? file.length() : 0L);
            resp.put("timestamp", Instant.now().toString());
            sendJson(exchange, 200, resp);
        }
    }

    // 2. Privacy-Preserving Aggregate Statistics Endpoint (/api/stats)
    static class StatsHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            if (!"GET".equalsIgnoreCase(exchange.getRequestMethod())) {
                sendError(exchange, 405, "Method not allowed");
                return;
            }

            synchronized (DB_LOCK) {
                try {
                    File file = new File(DB_FILE);
                    boolean dbReady = file.exists() && file.length() > 0;
                    Map<String, Object> store = readStore();

                    List<Object> hospitals = asList(store.get("hospitals"));
                    List<Object> donors = asList(store.get("donors"));
                    List<Object> requests = asList(store.get("emergencyRequests"));
                    List<Object> camps = asList(store.get("camps"));
                    List<Object> users = asList(store.get("users"));
                    List<Object> donorDataRequests = asList(store.get("donorDataRequests"));

                    int consentedDonors = 0;
                    int availableVerifiedDonors = 0;
                    int pendingReviewDonors = 0;
                    if (donors != null) {
                        for (Object obj : donors) {
                            Map<String, Object> d = asMap(obj);
                            if (d == null) continue;
                            boolean consented = asBool(d.get("publicListingConsent"), false);
                            boolean verified = asBool(d.get("verified"), false);
                            String status = asString(d.get("status"));
                            String review = asString(d.get("medicalReviewStatus"));
                            if (consented) consentedDonors++;
                            if (verified && "Available".equals(status)) availableVerifiedDonors++;
                            if ("Pending".equals(review) || "Pending Review".equals(status)) pendingReviewDonors++;
                        }
                    }

                    int activeRequests = 0;
                    int fulfilledRequests = 0;
                    if (requests != null) {
                        for (Object obj : requests) {
                            Map<String, Object> r = asMap(obj);
                            if (r == null) continue;
                            String status = asString(r.get("status"));
                            if ("Active".equals(status)) activeRequests++;
                            else if ("Fulfilled".equals(status)) fulfilledRequests++;
                        }
                    }

                    Map<String, Object> counts = new LinkedHashMap<>();
                    counts.put("hospitals", hospitals != null ? hospitals.size() : 0);
                    counts.put("donors", donors != null ? donors.size() : 0);
                    counts.put("consentedDonors", consentedDonors);
                    counts.put("availableVerifiedDonors", availableVerifiedDonors);
                    counts.put("pendingReviewDonors", pendingReviewDonors);
                    counts.put("emergencyRequests", requests != null ? requests.size() : 0);
                    counts.put("activeRequests", activeRequests);
                    counts.put("fulfilledRequests", fulfilledRequests);
                    counts.put("camps", camps != null ? camps.size() : 0);
                    counts.put("users", users != null ? users.size() : 0);
                    counts.put("donorDataRequests", donorDataRequests != null ? donorDataRequests.size() : 0);

                    Map<String, Object> resp = new LinkedHashMap<>();
                    resp.put("status", "UP");
                    resp.put("database", "Connected");
                    resp.put("storage", "Local JSON Persistence");
                    resp.put("dbFileExists", dbReady);
                    resp.put("dbSizeBytes", dbReady ? file.length() : 0L);
                    resp.put("counts", counts);
                    resp.put("timestamp", Instant.now().toString());
                    sendJson(exchange, 200, resp);
                } catch (Exception ex) {
                    sendError(exchange, 500, "Failed to compute database statistics: " + ex.getMessage());
                }
            }
        }
    }

    // 3. Authentication Login Handler (/api/auth/login)
    static class AuthLoginHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
                sendError(exchange, 405, "Method not allowed");
                return;
            }

            String body = readBodyLimited(exchange, MAX_RECORD_BYTES);
            if (body == null) return;

            Map<String, Object> req;
            try {
                req = asMap(JsonCodec.parse(body));
            } catch (Exception ex) {
                sendError(exchange, 400, "Invalid JSON login payload");
                return;
            }
            if (req == null) {
                sendError(exchange, 400, "Invalid JSON login payload");
                return;
            }

            String username = asString(req.get("username"));
            String password = asString(req.get("password"));
            if (username == null || password == null || username.isBlank() || password.isBlank()) {
                sendError(exchange, 400, "Username and password are required");
                return;
            }

            String trimmedUser = username.trim();
            String userThrottleKey = loginThrottleKey("user", trimmedUser);
            String ipThrottleKey = loginThrottleKey("ip", getClientIp(exchange));
            if (isLoginBlocked(userThrottleKey) || isLoginBlocked(ipThrottleKey)) {
                sendError(exchange, 429, "Too many failed login attempts. Please try again in a minute.");
                return;
            }

            synchronized (DB_LOCK) {
                try {
                    Map<String, Object> store = readStore();
                    List<Object> users = asList(store.get("users"));
                    Map<String, Object> matchedUser = null;

                    if (users != null) {
                        for (Object uObj : users) {
                            Map<String, Object> u = asMap(uObj);
                            if (u != null && (trimmedUser.equalsIgnoreCase(asString(u.get("username")))
                                    || trimmedUser.equalsIgnoreCase(asString(u.get("email")))) ) {
                                matchedUser = u;
                                break;
                            }
                        }
                    }

                    if (matchedUser == null) {
                        recordLoginFailure(userThrottleKey);
                        recordLoginFailure(ipThrottleKey);
                        sendError(exchange, 401, "Invalid username or password");
                        return;
                    }

                    String storedHash = asString(matchedUser.get("passwordHash"));
                    String salt = asString(matchedUser.get("salt"));
                    if (storedHash == null || salt == null) {
                        recordLoginFailure(userThrottleKey);
                        recordLoginFailure(ipThrottleKey);
                        sendError(exchange, 401, "Invalid account configuration");
                        return;
                    }

                    if (!verifyPassword(password, salt, storedHash)) {
                        recordLoginFailure(userThrottleKey);
                        recordLoginFailure(ipThrottleKey);
                        sendError(exchange, 401, "Invalid username or password");
                        return;
                    }

                    clearLoginFailures(userThrottleKey);
                    clearLoginFailures(ipThrottleKey);
                    if (!storedHash.startsWith("pbkdf2$")) {
                        matchedUser.put("passwordHash", hashPassword(password, salt));
                        writeStore(store);
                    }

                    String id = asString(matchedUser.get("id"));
                    String role = asString(matchedUser.get("role"));
                    String fullName = asString(matchedUser.get("fullName"));
                    String hospitalId = asString(matchedUser.get("hospitalId"));
                    String donorId = asString(matchedUser.get("donorId"));

                    String token = generateToken();
                    long expiresAt = System.currentTimeMillis() + (24L * 60 * 60 * 1000);
                    ACTIVE_SESSIONS.put(token, new SessionUser(id, trimmedUser, role, fullName, hospitalId, donorId, expiresAt));

                    Map<String, Object> resp = new LinkedHashMap<>();
                    resp.put("status", "SUCCESS");
                    resp.put("message", "Authentication successful");
                    resp.put("token", token);
                    resp.put("user", userToSafeJson(id, trimmedUser, role, fullName, hospitalId, donorId));
                    sendJson(exchange, 200, resp);
                } catch (Exception ex) {
                    ex.printStackTrace();
                    sendError(exchange, 500, "Login processing failed: " + ex.getMessage());
                }
            }
        }
    }

    // 4. Authentication Register Handler (/api/auth/register)
    static class AuthRegisterHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
                sendError(exchange, 405, "Method not allowed");
                return;
            }

            String body = readBodyLimited(exchange, MAX_RECORD_BYTES);
            if (body == null) return;

            Map<String, Object> req;
            try {
                req = asMap(JsonCodec.parse(body));
            } catch (Exception ex) {
                sendError(exchange, 400, "Invalid JSON registration payload");
                return;
            }
            if (req == null) {
                sendError(exchange, 400, "Invalid JSON registration payload");
                return;
            }

            String username = asString(req.get("username"));
            String password = asString(req.get("password"));
            String fullName = asString(req.get("fullName"));
            String requestedDonorId = asString(req.get("donorId"));
            String donorPhone = asString(req.get("donorPhone"));
            if (username != null) username = username.trim();
            if (fullName != null) fullName = fullName.trim();
            if (requestedDonorId != null) requestedDonorId = requestedDonorId.trim();

            if (username == null || password == null || username.length() < 3 || username.length() > 64
                    || password.length() < 8 || password.length() > 128
                    || fullName == null || fullName.isEmpty() || fullName.length() > 120) {
                sendError(exchange, 400, "Enter a name under 120 characters, a username of 3–64 characters, and a password of 8–128 characters");
                return;
            }
            boolean hasDonorId = !isBlank(requestedDonorId);
            boolean hasDonorPhone = !isBlank(donorPhone);
            if (hasDonorId != hasDonorPhone) {
                sendError(exchange, 400, "Provide both donorId and donorPhone to link an existing donor record");
                return;
            }
            if (!username.matches("[a-zA-Z0-9._-]+")) {
                sendError(exchange, 400, "Username may only contain letters, numbers, dots, underscores, and hyphens");
                return;
            }

            // SECURITY: Public account registration always creates standard "donor" role only.
            String role = "donor";

            synchronized (DB_LOCK) {
                try {
                    Map<String, Object> store = readStore();
                    List<Object> users = ensureList(store, "users");

                    for (Object uObj : users) {
                        Map<String, Object> u = asMap(uObj);
                        if (u != null && username.equalsIgnoreCase(asString(u.get("username")))) {
                            sendError(exchange, 409, "Username already registered");
                            return;
                        }
                    }

                    String linkedDonorId = null;
                    if (hasDonorId) {
                        List<Object> donors = ensureList(store, "donors");
                        Map<String, Object> donor = findById(donors, requestedDonorId);
                        if (donor == null || !normalizePhone(asString(donor.get("phone"))).equals(normalizePhone(donorPhone))) {
                            sendError(exchange, 404, "Donor record and registered phone could not be matched");
                            return;
                        }
                        for (Object userObject : users) {
                            Map<String, Object> existingUser = asMap(userObject);
                            if (existingUser != null && requestedDonorId.equals(asString(existingUser.get("donorId")))) {
                                sendError(exchange, 409, "This donor record is already linked to an account");
                                return;
                            }
                        }
                        linkedDonorId = asString(donor.get("id"));
                    }

                    String salt = generateSalt();
                    String hash = hashPassword(password, salt);
                    String userId = generateUniqueId("USR-", users);
                    String effectiveName = (fullName != null && !fullName.isEmpty()) ? fullName : username;

                    Map<String, Object> newUser = new LinkedHashMap<>();
                    newUser.put("id", userId);
                    newUser.put("username", username);
                    newUser.put("passwordHash", hash);
                    newUser.put("salt", salt);
                    newUser.put("role", role);
                    newUser.put("fullName", effectiveName);
                    if (!isBlank(linkedDonorId)) newUser.put("donorId", linkedDonorId);
                    newUser.put("createdAt", Instant.now().toString());
                    users.add(0, newUser);

                    writeStore(store);

                    String token = generateToken();
                    long expiresAt = System.currentTimeMillis() + (24L * 60 * 60 * 1000);
                    ACTIVE_SESSIONS.put(token, new SessionUser(userId, username, role, effectiveName, null, linkedDonorId, expiresAt));

                    Map<String, Object> resp = new LinkedHashMap<>();
                    resp.put("status", "SUCCESS");
                    resp.put("message", "Account created");
                    resp.put("token", token);
                    resp.put("user", userToSafeJson(userId, username, role, effectiveName, null, linkedDonorId));
                    sendJson(exchange, 201, resp);
                } catch (Exception ex) {
                    ex.printStackTrace();
                    sendError(exchange, 500, "Registration failed: " + ex.getMessage());
                }
            }
        }
    }

    // 5. Authentication Me Handler (/api/auth/me)
    static class AuthMeHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;

            SessionUser user = authenticateRequest(exchange);
            if (user == null) {
                Map<String, Object> resp = new LinkedHashMap<>();
                resp.put("authenticated", false);
                resp.put("error", "No active session");
                sendJson(exchange, 401, resp);
                return;
            }

            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("authenticated", true);
            resp.put("user", userToSafeJson(user.userId, user.username, user.role, user.fullName, user.hospitalId, user.donorId));
            sendJson(exchange, 200, resp);
        }
    }

    // 6. Authentication Logout Handler (/api/auth/logout)
    static class AuthLogoutHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;

            String authHeader = exchange.getRequestHeaders().getFirst("Authorization");
            if (authHeader != null && authHeader.startsWith("Bearer ")) {
                String token = authHeader.substring(7).trim();
                ACTIVE_SESSIONS.remove(token);
            }
            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("status", "SUCCESS");
            resp.put("message", "Logged out successfully");
            sendJson(exchange, 200, resp);
        }
    }

    // 7. Database Sync / State Handler (/api/db)
    static class DatabaseHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            String method = exchange.getRequestMethod();
            SessionUser user = authenticateRequest(exchange);

            if ("GET".equalsIgnoreCase(method)) {
                synchronized (DB_LOCK) {
                    try {
                        Map<String, Object> store = readStore();
                        Map<String, Object> safeView = buildSafeDbView(store, user);
                        sendJson(exchange, 200, safeView);
                    } catch (Exception ex) {
                        sendError(exchange, 500, "Failed to read server database: " + ex.getMessage());
                    }
                }
            } else if ("POST".equalsIgnoreCase(method) || "PUT".equalsIgnoreCase(method)) {
                if (user == null) {
                    sendError(exchange, 401, "Authentication required to overwrite the database store.");
                    return;
                }
                if (!isAdmin(user)) {
                    sendError(exchange, 403, "Administrator privileges required for full database sync.");
                    return;
                }

                String body = readBodyLimited(exchange, MAX_DB_SYNC_BYTES);
                if (body == null) return;

                Map<String, Object> incoming;
                try {
                    incoming = asMap(JsonCodec.parse(body));
                } catch (Exception ex) {
                    sendError(exchange, 400, "Invalid JSON payload received by server");
                    return;
                }
                if (incoming == null || !incoming.containsKey("hospitals") || !incoming.containsKey("donors")) {
                    sendError(exchange, 400, "Database payload missing required collections");
                    return;
                }

                synchronized (DB_LOCK) {
                    try {
                        // SECURITY: Always preserve existing hashed user accounts from disk.
                        Map<String, Object> existingStore = readStore();
                        List<Object> existingUsers = asList(existingStore.get("users"));

                        Map<String, Object> finalStore = new LinkedHashMap<>();
                        if (existingUsers != null) {
                            finalStore.put("users", existingUsers);
                        }
                        for (Map.Entry<String, Object> entry : incoming.entrySet()) {
                            if (!"users".equals(entry.getKey())) {
                                finalStore.put(entry.getKey(), entry.getValue());
                            }
                        }

                        writeStore(finalStore);
                        System.out.println("[Database] Admin DB sync persisted to " + DB_FILE + " at " + Instant.now());

                        Map<String, Object> resp = new LinkedHashMap<>();
                        resp.put("status", "SUCCESS");
                        resp.put("message", "Database persisted successfully to server JSON store");
                        resp.put("timestamp", Instant.now().toString());
                        sendJson(exchange, 200, resp);
                    } catch (Exception ex) {
                        ex.printStackTrace();
                        sendError(exchange, 500, "Server failed to persist database: " + ex.getMessage());
                    }
                }
            } else {
                sendError(exchange, 405, "HTTP method not allowed. Expected GET or POST.");
            }
        }
    }

    // 8. Dedicated Donors API Endpoint (/api/donors)
    static class DonorsHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            String method = exchange.getRequestMethod();
            SessionUser user = authenticateRequest(exchange);

            if ("GET".equalsIgnoreCase(method)) {
                synchronized (DB_LOCK) {
                    try {
                        Map<String, Object> store = readStore();
                        List<Object> filtered = sanitizeDonorList(asList(store.get("donors")), user);
                        Map<String, Object> resp = new LinkedHashMap<>();
                        resp.put("donors", filtered);
                        resp.put("count", filtered.size());
                        sendJson(exchange, 200, resp);
                    } catch (Exception ex) {
                        sendError(exchange, 500, "Failed to load donors: " + ex.getMessage());
                    }
                }
            } else if ("POST".equalsIgnoreCase(method)) {
                String body = readBodyLimited(exchange, MAX_RECORD_BYTES);
                if (body == null) return;

                Map<String, Object> req;
                try {
                    req = asMap(JsonCodec.parse(body));
                } catch (Exception ex) {
                    sendError(exchange, 400, "Invalid donor JSON payload");
                    return;
                }
                if (req == null) {
                    sendError(exchange, 400, "Invalid donor JSON payload");
                    return;
                }

                String fullName = asString(req.get("fullName"));
                String bloodGroup = asString(req.get("bloodGroup"));
                String phone = asString(req.get("phone"));
                String city = asString(req.get("city"));

                if (isBlank(fullName) || isBlank(phone) || isBlank(city) || !VALID_BLOOD_GROUPS.contains(bloodGroup)) {
                    sendError(exchange, 400, "Valid fullName, bloodGroup, phone, and city are required");
                    return;
                }

                Integer ageValue = asExactInt(req.get("age"));
                int age = ageValue == null ? -1 : ageValue;
                Object weightValue = req.get("weight");
                double weight = weightValue instanceof Number weightNumber ? weightNumber.doubleValue() : Double.NaN;
                if (age < 18 || age > 65) {
                    sendError(exchange, 400, "Donor age must be between 18 and 65");
                    return;
                }
                if (!Double.isFinite(weight) || weight < 50 || weight > 500) {
                    sendError(exchange, 400, "Donor weight must be between 50 and 500 kg");
                    return;
                }
                String normalizedPhone = normalizePhone(phone);
                if (normalizedPhone.length() < 10 || normalizedPhone.length() > 15) {
                    sendError(exchange, 400, "Enter a valid phone number containing 10 to 15 digits");
                    return;
                }
                if (fullName.trim().length() > 120 || city.trim().length() > 100
                        || phone.trim().length() > 32
                        || (!isBlank(asString(req.get("email"))) && asString(req.get("email")).trim().length() > 254)) {
                    sendError(exchange, 400, "One or more donor fields are too long");
                    return;
                }
                if (!(req.get("publicListingConsent") instanceof Boolean consent) || !consent) {
                    sendError(exchange, 400, "Donor must give public listing consent");
                    return;
                }
                String lastDonated = asString(req.get("lastDonated"));
                if (!isBlank(lastDonated)) {
                    try {
                        LocalDate lastDate = LocalDate.parse(lastDonated.trim().substring(0, Math.min(10, lastDonated.trim().length())));
                        if (lastDate.isAfter(LocalDate.now())) {
                            sendError(exchange, 400, "Last donation date cannot be in the future");
                            return;
                        }
                    } catch (Exception invalidDate) {
                        sendError(exchange, 400, "Last donation date must use YYYY-MM-DD format");
                        return;
                    }
                }

                synchronized (DB_LOCK) {
                    try {
                        Map<String, Object> store = readStore();
                        List<Object> donors = ensureList(store, "donors");

                        String normalizedName = fullName.trim().toLowerCase(LocaleRoot());
                        for (Object donorObject : donors) {
                            Map<String, Object> existingDonor = asMap(donorObject);
                            if (existingDonor == null) continue;
                            if (normalizedName.equals(asString(existingDonor.get("fullName")) == null
                                    ? ""
                                    : asString(existingDonor.get("fullName")).trim().toLowerCase(LocaleRoot()))
                                    && normalizedPhone.equals(normalizePhone(asString(existingDonor.get("phone"))))) {
                                sendError(exchange, 409, "A donor record with this name and phone already exists. Use donor information management instead.");
                                return;
                            }
                        }

                        String assignedId = generateUniqueId("DNR-", donors);

                        int defaultCount = (!isBlank(lastDonated)) ? 1 : 0;

                        Map<String, Object> newDonor = new LinkedHashMap<>();
                        newDonor.put("id", assignedId);
                        newDonor.put("fullName", fullName.trim());
                        newDonor.put("bloodGroup", bloodGroup);
                        newDonor.put("city", city.trim());
                        newDonor.put("phone", phone.trim());
                        if (!isBlank(asString(req.get("email")))) {
                            newDonor.put("email", asString(req.get("email")).trim());
                        }
                        newDonor.put("age", age);
                        if (!isBlank(asString(req.get("gender")))) {
                            newDonor.put("gender", asString(req.get("gender")).trim());
                        }
                        newDonor.put("weight", weight);
                        newDonor.put("lastDonated", !isBlank(lastDonated) ? lastDonated.trim() : null);
                        newDonor.put("donationCount", defaultCount);
                        newDonor.put("badge", defaultCount > 0 ? "Active Lifesaver" : "First-Time Champion");
                        // Self-registration always starts pending medical review
                        newDonor.put("status", "Pending Review");
                        newDonor.put("verified", false);
                        newDonor.put("medicalReviewStatus", "Pending");
                        newDonor.put("readyForEmergencyCall", asBool(req.get("readyForEmergencyCall"), false));
                        // ==== Consent validation (added per project brief & AGENTS.md) ====
                        newDonor.put("publicListingConsent", consent);
                        newDonor.put("registeredAt", Instant.now().toString());

                        donors.add(0, newDonor);
                        writeStore(store);

                        System.out.println("[Database] Registered donor " + assignedId + " via /api/donors at " + Instant.now());

                        Map<String, Object> resp = new LinkedHashMap<>();
                        resp.put("status", "SUCCESS");
                        resp.put("message", "Donor registered and persisted to server store");
                        resp.put("id", assignedId);
                        resp.put("donor", sanitizeDonorRecord(newDonor, false, true));
                        resp.put("timestamp", Instant.now().toString());
                        sendJson(exchange, 200, resp);
                    } catch (Exception ex) {
                        ex.printStackTrace();
                        sendError(exchange, 500, "Server failed to register donor: " + ex.getMessage());
                    }
                }
            } else {
                sendError(exchange, 405, "Method not allowed");
            }
        }
    }

    // 9. Donor Self-Service Data Request / Consent Endpoint (/api/donors/manage)
    static class DonorManageHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
                sendError(exchange, 405, "Method not allowed");
                return;
            }

            String body = readBodyLimited(exchange, MAX_RECORD_BYTES);
            if (body == null) return;

            Map<String, Object> req;
            try {
                req = asMap(JsonCodec.parse(body));
            } catch (Exception ex) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }
            if (req == null) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }

            String donorId = asString(req.get("donorId"));
            String phone = asString(req.get("phone"));
            String requestType = asString(req.get("requestType"));
            String details = asString(req.get("details"));

            if (isBlank(donorId) || isBlank(phone) || isBlank(requestType)) {
                sendError(exchange, 400, "donorId, registered phone, and requestType are required");
                return;
            }
            String normId = donorId.trim();
            String normPhone = normalizePhone(phone);
            String cleanType = requestType.trim();
            String cleanDetails = details != null ? details.trim() : "";

            synchronized (DB_LOCK) {
                try {
                    Map<String, Object> store = readStore();
                    List<Object> donors = ensureList(store, "donors");
                    List<Object> dataRequests = ensureList(store, "donorDataRequests");

                    Map<String, Object> matchedDonor = null;
                    for (Object obj : donors) {
                        Map<String, Object> d = asMap(obj);
                        if (d == null) continue;
                        String id = asString(d.get("id"));
                        String dPhone = asString(d.get("phone"));
                        if (id != null && normId.equalsIgnoreCase(id.trim()) && normPhone.equals(normalizePhone(dPhone))) {
                            matchedDonor = d;
                            break;
                        }
                    }

                    if (matchedDonor == null) {
                        sendError(exchange, 404, "We could not match that donor ID and registered phone.");
                        return;
                    }

                    String reqStatus = "Pending review";
                    if ("availability".equals(cleanType)) {
                        String val = cleanDetails.toLowerCase(LocaleRoot());
                        if (!"available".equals(val) && !"unavailable".equals(val)) {
                            sendError(exchange, 400, "For an availability update, enter Available or Unavailable.");
                            return;
                        }
                        if ("available".equals(val) && !asBool(matchedDonor.get("verified"), false)) {
                            sendError(exchange, 400, "Availability can be set to Available only after a qualified medical professional records approval.");
                            return;
                        }
                        matchedDonor.put("status", "available".equals(val) ? "Available" : "Unavailable");
                        reqStatus = "Completed";
                    } else if ("listing_consent".equals(cleanType)) {
                        matchedDonor.put("publicListingConsent", true);
                        reqStatus = "Completed";
                    } else if ("removal".equals(cleanType)) {
                        matchedDonor.put("publicListingConsent", false);
                        matchedDonor.put("readyForEmergencyCall", false);
                        reqStatus = "Pending review";
                    } else if ("correction".equals(cleanType)) {
                        if (cleanDetails.isEmpty()) {
                            sendError(exchange, 400, "Describe the correction you want made.");
                            return;
                        }
                        reqStatus = "Pending review";
                    } else {
                        sendError(exchange, 400, "Unsupported donor requestType");
                        return;
                    }

                    Map<String, Object> logItem = new LinkedHashMap<>();
                    logItem.put("id", "DRQ-" + System.currentTimeMillis());
                    logItem.put("donorId", matchedDonor.get("id"));
                    logItem.put("requestType", cleanType);
                    logItem.put("details", cleanDetails);
                    logItem.put("status", reqStatus);
                    logItem.put("submittedAt", Instant.now().toString());
                    dataRequests.add(0, logItem);

                    writeStore(store);
                    System.out.println("[Database] Donor manage request (" + cleanType + ") saved for " + matchedDonor.get("id"));

                    Map<String, Object> resp = new LinkedHashMap<>();
                    resp.put("status", "SUCCESS");
                    resp.put("requestStatus", reqStatus);
                    resp.put("donor", sanitizeDonorRecord(matchedDonor, false, true));
                    resp.put("request", logItem);
                    sendJson(exchange, 200, resp);
                } catch (Exception ex) {
                    ex.printStackTrace();
                    sendError(exchange, 500, "Failed to process donor request: " + ex.getMessage());
                }
            }
        }
    }

    // Admin-only resolution for donor correction/removal requests.
    static class DonorDataRequestResolutionHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
                sendError(exchange, 405, "Method not allowed");
                return;
            }
            SessionUser user = authenticateRequest(exchange);
            if (user == null) {
                sendError(exchange, 401, "Authentication required");
                return;
            }
            if (!isAdmin(user)) {
                sendError(exchange, 403, "Administrator access required");
                return;
            }

            String body = readBodyLimited(exchange, MAX_RECORD_BYTES);
            if (body == null) return;
            Map<String, Object> req;
            try {
                req = asMap(JsonCodec.parse(body));
            } catch (Exception ex) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }
            String requestId = req == null ? null : asString(req.get("requestId"));
            String resolution = req == null ? null : asString(req.get("resolution"));
            if (isBlank(requestId) || isBlank(resolution) || !Set.of("Completed", "Rejected").contains(resolution)) {
                sendError(exchange, 400, "requestId and a Completed or Rejected resolution are required");
                return;
            }

            synchronized (DB_LOCK) {
                try {
                    Map<String, Object> store = readStore();
                    List<Object> requests = ensureList(store, "donorDataRequests");
                    for (Object item : requests) {
                        Map<String, Object> request = asMap(item);
                        if (request == null || !requestId.trim().equals(asString(request.get("id")))) continue;
                        String currentStatus = asString(request.get("status"));
                        if (!"Pending review".equalsIgnoreCase(currentStatus)
                                && !"Pending Review".equalsIgnoreCase(currentStatus)
                                && !"Pending".equalsIgnoreCase(currentStatus)) {
                            sendError(exchange, 409, "This donor request has already been reviewed");
                            return;
                        }
                        request.put("status", resolution);
                        request.put("reviewedAt", Instant.now().toString());
                        request.put("reviewedBy", user.username);
                        writeStore(store);
                        Map<String, Object> response = new LinkedHashMap<>();
                        response.put("status", "SUCCESS");
                        response.put("request", request);
                        sendJson(exchange, 200, response);
                        return;
                    }
                    sendError(exchange, 404, "Donor request not found");
                } catch (Exception ex) {
                    sendError(exchange, 500, "Failed to resolve donor request");
                }
            }
        }
    }

    // 10. Medical Review Endpoint for Staff / Admin (/api/donors/review)
    static class DonorReviewHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
                sendError(exchange, 405, "Method not allowed");
                return;
            }

            SessionUser user = authenticateRequest(exchange);
            if (user == null) {
                sendError(exchange, 401, "Staff or administrator sign-in required to record a medical review.");
                return;
            }
            if (!isPrivileged(user)) {
                sendError(exchange, 403, "Only hospital staff or administrators can record a medical review.");
                return;
            }

            String body = readBodyLimited(exchange, MAX_RECORD_BYTES);
            if (body == null) return;

            Map<String, Object> req;
            try {
                req = asMap(JsonCodec.parse(body));
            } catch (Exception ex) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }
            if (req == null) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }

            String donorId = asString(req.get("donorId"));
            if (isBlank(donorId) || !req.containsKey("approved")) {
                sendError(exchange, 400, "donorId and approved boolean are required");
                return;
            }
            if (!(req.get("approved") instanceof Boolean approvedValue)) {
                sendError(exchange, 400, "approved must be a boolean");
                return;
            }
            boolean approved = approvedValue;

            synchronized (DB_LOCK) {
                try {
                    Map<String, Object> store = readStore();
                    List<Object> donors = ensureList(store, "donors");
                    Map<String, Object> matched = findById(donors, donorId.trim());
                    if (matched == null) {
                        sendError(exchange, 404, "Donor record not found");
                        return;
                    }

                    if (approved) {
                        String lastDonated = asString(matched.get("lastDonated"));
                        if (!isBlank(lastDonated)) {
                            LocalDate lastDate;
                            try {
                                String datePart = lastDonated.trim();
                                lastDate = LocalDate.parse(datePart.length() >= 10 ? datePart.substring(0, 10) : datePart);
                            } catch (Exception invalidDate) {
                                sendError(exchange, 400, "Donor last-donation date is invalid; correct it before approving this review");
                                return;
                            }
                            long daysSince = ChronoUnit.DAYS.between(lastDate, LocalDate.now());
                            if (daysSince < 90) {
                                sendError(exchange, 400, "The donor must complete the 90-day donation interval before approval");
                                return;
                            }
                        }
                    }

                    matched.put("verified", approved);
                    matched.put("medicalReviewStatus", approved ? "Approved" : "Not approved");
                    // Medical approval does not itself mean the donor has opted in to be available now.
                    matched.put("status", "Unavailable");
                    matched.put("reviewedBy", user.username);
                    matched.put("reviewedAt", Instant.now().toString());

                    writeStore(store);
                    System.out.println("[Database] Donor " + donorId + " medical review recorded by " + user.username + ": " + matched.get("medicalReviewStatus"));

                    Map<String, Object> resp = new LinkedHashMap<>();
                    resp.put("status", "SUCCESS");
                    resp.put("donor", matched);
                    sendJson(exchange, 200, resp);
                } catch (Exception ex) {
                    sendError(exchange, 500, "Failed to record medical review: " + ex.getMessage());
                }
            }
        }
    }

    // 11. Dedicated Requests API Endpoint (/api/requests)
    static class RequestsHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            String method = exchange.getRequestMethod();

            if ("GET".equalsIgnoreCase(method)) {
                synchronized (DB_LOCK) {
                    try {
                        Map<String, Object> store = readStore();
                        List<Object> requests = asList(store.get("emergencyRequests"));
                        if (requests == null) requests = new ArrayList<>();
                        Map<String, Object> resp = new LinkedHashMap<>();
                        resp.put("emergencyRequests", requests);
                        resp.put("count", requests.size());
                        sendJson(exchange, 200, resp);
                    } catch (Exception ex) {
                        sendError(exchange, 500, "Failed to read emergency requests: " + ex.getMessage());
                    }
                }
            } else if ("POST".equalsIgnoreCase(method)) {
                String body = readBodyLimited(exchange, MAX_RECORD_BYTES);
                if (body == null) return;

                Map<String, Object> req;
                try {
                    req = asMap(JsonCodec.parse(body));
                } catch (Exception ex) {
                    sendError(exchange, 400, "Invalid request JSON payload");
                    return;
                }
                if (req == null) {
                    sendError(exchange, 400, "Invalid request JSON payload");
                    return;
                }

                String patientName = asString(req.get("patientName"));
                String bloodGroup = asString(req.get("bloodGroup"));
                String hospitalName = asString(req.get("hospitalName"));
                String contactPhone = asString(req.get("contactPhone"));
                SessionUser user = authenticateRequest(exchange);

                if (isBlank(patientName) || !VALID_BLOOD_GROUPS.contains(bloodGroup) || isBlank(hospitalName) || isBlank(contactPhone)) {
                    sendError(exchange, 400, "Valid patientName, bloodGroup, hospitalName, and contactPhone are required");
                    return;
                }
                if (!(req.get("requesterPublicConsent") instanceof Boolean requestConsent) || !requestConsent) {
                    sendError(exchange, 400, "Confirm permission to share patient and contact details on the public request");
                    return;
                }
                String normalizedContact = normalizePhone(contactPhone);
                if (normalizedContact.length() < 7 || normalizedContact.length() > 15) {
                    sendError(exchange, 400, "Enter a valid contact phone number containing 7 to 15 digits");
                    return;
                }
                String contactPerson = asString(req.get("contactPerson"));
                String caseDetails = asString(req.get("caseDetails"));
                String component = asString(req.get("component"));
                if (patientName.trim().length() > 120 || hospitalName.trim().length() > 180
                        || contactPhone.trim().length() > 32
                        || (!isBlank(contactPerson) && contactPerson.trim().length() > 120)
                        || (!isBlank(caseDetails) && caseDetails.length() > 2000)
                        || (!isBlank(component) && component.trim().length() > 80)) {
                    sendError(exchange, 400, "One or more request fields are too long");
                    return;
                }
                int patientAge = asExactInt(req.get("patientAge")) == null ? 30 : asExactInt(req.get("patientAge"));
                int unitsNeeded = asExactInt(req.get("unitsNeeded")) == null ? 1 : asExactInt(req.get("unitsNeeded"));
                if (patientAge < 1 || patientAge > 120 || unitsNeeded < 1 || unitsNeeded > 1000) {
                    sendError(exchange, 400, "Patient age or requested units are outside the allowed range");
                    return;
                }

                synchronized (DB_LOCK) {
                    try {
                        Map<String, Object> store = readStore();
                        List<Object> requests = ensureList(store, "emergencyRequests");
                        List<Object> hospitals = ensureList(store, "hospitals");
                        String requestedHospId = asString(req.get("hospitalId"));
                        Map<String, Object> hospitalLookup = new LinkedHashMap<>();
                        hospitalLookup.put("hospitalName", hospitalName.trim());
                        String resolvedHospId = resolveRequestHospitalId(hospitalLookup, hospitals);
                        String resolvedHospitalName = hospitalName.trim();
                        if (user != null && "hospital_staff".equals(user.role)) {
                            if (isBlank(user.hospitalId) || (!isBlank(requestedHospId)
                                    && !user.hospitalId.equals(requestedHospId.trim()))) {
                                sendError(exchange, 403, "Hospital staff can create requests only for their assigned hospital");
                                return;
                            }
                            resolvedHospId = user.hospitalId;
                            Map<String, Object> assignedHospital = findById(hospitals, resolvedHospId);
                            if (assignedHospital == null) {
                                sendError(exchange, 403, "Your staff account has no valid hospital assignment");
                                return;
                            }
                            resolvedHospitalName = asString(assignedHospital.get("name"));
                        } else if (user != null && isAdmin(user) && !isBlank(requestedHospId)) {
                            if (findById(hospitals, requestedHospId.trim()) == null) {
                                sendError(exchange, 400, "Selected hospital was not found");
                                return;
                            }
                            resolvedHospId = requestedHospId.trim();
                        }
                        String assignedId = generateUniqueId("REQ-", requests);

                        Map<String, Object> newReq = new LinkedHashMap<>();
                        newReq.put("id", assignedId);
                        newReq.put("patientName", patientName.trim());
                        newReq.put("patientAge", patientAge);
                        newReq.put("bloodGroup", bloodGroup);
                        newReq.put("component", !isBlank(component) ? component.trim() : "Whole Blood");
                        newReq.put("unitsNeeded", unitsNeeded);
                        newReq.put("unitsFulfilled", 0);
                        String urgency = asString(req.get("urgency"));
                        if (!"Critical".equals(urgency) && !"Urgent".equals(urgency) && !"Normal".equals(urgency)) {
                            urgency = "Urgent";
                        }
                        newReq.put("urgency", urgency);
                        newReq.put("hospitalName", resolvedHospitalName);
                        if (!isBlank(resolvedHospId)) newReq.put("hospitalId", resolvedHospId);
                        newReq.put("hospitalCity", !isBlank(asString(req.get("hospitalCity"))) ? asString(req.get("hospitalCity")).trim() : "Metro City");
                        newReq.put("contactPerson", !isBlank(contactPerson) ? contactPerson.trim() : "Attendant");
                        newReq.put("contactPhone", contactPhone.trim());
                        newReq.put("caseDetails", !isBlank(caseDetails) ? caseDetails.trim() : "");
                        newReq.put("status", "Active");
                        newReq.put("verified", isPrivileged(user));
                        newReq.put("requesterPublicConsent", requestConsent);
                        newReq.put("createdAt", Instant.now().toString());

                        requests.add(0, newReq);
                        writeStore(store);

                        System.out.println("[Database] Created SOS request " + assignedId + " via /api/requests at " + Instant.now());

                        Map<String, Object> resp = new LinkedHashMap<>();
                        resp.put("status", "SUCCESS");
                        resp.put("message", "Request created and persisted to server store");
                        resp.put("id", assignedId);
                        resp.put("request", newReq);
                        resp.put("timestamp", Instant.now().toString());
                        sendJson(exchange, 200, resp);
                    } catch (Exception ex) {
                        ex.printStackTrace();
                        sendError(exchange, 500, "Server failed to create request: " + ex.getMessage());
                    }
                }
            } else {
                sendError(exchange, 405, "Method not allowed");
            }
        }
    }

    // 12. Request Resolution / Pledge Handler (/api/requests/resolve)
    static class RequestResolveHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
                sendError(exchange, 405, "Method not allowed");
                return;
            }

            SessionUser user = authenticateRequest(exchange);
            if (user == null) {
                sendError(exchange, 401, "Authentication required to pledge or update emergency requests.");
                return;
            }

            String body = readBodyLimited(exchange, MAX_RECORD_BYTES);
            if (body == null) return;

            Map<String, Object> req;
            try {
                req = asMap(JsonCodec.parse(body));
            } catch (Exception ex) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }
            if (req == null) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }

            String reqId = asString(req.get("requestId"));
            String action = asString(req.get("action"));
            String status = asString(req.get("status"));
            if (isBlank(reqId)) {
                sendError(exchange, 400, "requestId is required");
                return;
            }

            boolean privileged = isPrivileged(user);
            if ("verify".equalsIgnoreCase(action == null ? "" : action.trim())) {
                if (!privileged) {
                    sendError(exchange, 403, "Hospital staff or admin login required to verify SOS requests");
                    return;
                }
                if (!(req.get("verified") instanceof Boolean verifiedValue)) {
                    sendError(exchange, 400, "verified must be a boolean");
                    return;
                }
                synchronized (DB_LOCK) {
                    try {
                        Map<String, Object> store = readStore();
                        List<Object> requests = ensureList(store, "emergencyRequests");
                        List<Object> hospitals = ensureList(store, "hospitals");
                        Map<String, Object> matched = findById(requests, reqId.trim());
                        if (matched == null) {
                            sendError(exchange, 404, "Request not found");
                            return;
                        }
                        String ownerHospitalId = resolveRequestHospitalId(matched, hospitals);
                        if (!canAccessHospital(user, ownerHospitalId)) {
                            sendError(exchange, 403, "You can verify requests only for your assigned hospital");
                            return;
                        }
                        if (!isBlank(ownerHospitalId) && isBlank(asString(matched.get("hospitalId")))) {
                            matched.put("hospitalId", ownerHospitalId);
                        }
                        matched.put("verified", verifiedValue);
                        matched.put("verifiedBy", user.username);
                        matched.put("verifiedAt", Instant.now().toString());
                        writeStore(store);

                        Map<String, Object> resp = new LinkedHashMap<>();
                        resp.put("status", "SUCCESS");
                        resp.put("request", matched);
                        sendJson(exchange, 200, resp);
                    } catch (Exception ex) {
                        sendError(exchange, 500, "Failed to verify request: " + ex.getMessage());
                    }
                }
                return;
            }

            boolean isPledgeAction = "pledge".equalsIgnoreCase(action != null ? action.trim() : "")
                    || (isBlank(action) && !privileged && ("Active".equals(status) || isBlank(status)));

            if (isPledgeAction) {
                if (!isBlank(status) && !"Active".equals(status)) {
                    sendError(exchange, 403, "Hospital staff or admin login required to change request status to " + status);
                    return;
                }
                int pledgeUnits = 1;
                if (req.containsKey("pledgeUnits")) {
                    pledgeUnits = asInt(req.get("pledgeUnits"), -1);
                    if (pledgeUnits < 1) {
                        sendError(exchange, 400, "pledgeUnits must be at least 1");
                        return;
                    }
                }

                synchronized (DB_LOCK) {
                    try {
                        Map<String, Object> store = readStore();
                        List<Object> requests = ensureList(store, "emergencyRequests");
                        Map<String, Object> matched = findById(requests, reqId.trim());
                        if (matched == null) {
                            sendError(exchange, 404, "Request not found");
                            return;
                        }

                        String currentStatus = asString(matched.get("status"));
                        if (!"Active".equals(currentStatus)) {
                            sendError(exchange, 409, "Cannot pledge to a request with status " + currentStatus);
                            return;
                        }

                        int needed = Math.max(1, asInt(matched.get("unitsNeeded"), 1));
                        int currentFulfilled = Math.max(0, asInt(matched.get("unitsFulfilled"), 0));
                        int remaining = needed - currentFulfilled;
                        if (remaining <= 0) {
                            sendError(exchange, 409, "All needed units for this request are already pledged");
                            return;
                        }
                        if (pledgeUnits > remaining) {
                            sendError(exchange, 400, "Pledge units cannot exceed remaining units needed (" + remaining + ")");
                            return;
                        }

                        matched.put("unitsFulfilled", currentFulfilled + pledgeUnits);
                        writeStore(store);

                        Map<String, Object> resp = new LinkedHashMap<>();
                        resp.put("status", "SUCCESS");
                        resp.put("message", "Pledged " + pledgeUnits + " unit(s) for request " + reqId.trim());
                        resp.put("request", matched);
                        sendJson(exchange, 200, resp);
                    } catch (Exception ex) {
                        sendError(exchange, 500, "Failed to record pledge: " + ex.getMessage());
                    }
                }
                return;
            }

            if (isBlank(status)) {
                sendError(exchange, 400, "requestId and status are required");
                return;
            }
            if (!"Active".equals(status) && !"Fulfilled".equals(status) && !"Cancelled".equals(status)) {
                sendError(exchange, 400, "status must be Active, Fulfilled, or Cancelled");
                return;
            }
            if (!privileged) {
                sendError(exchange, 403, "Hospital staff or admin login required to change official request status");
                return;
            }

            synchronized (DB_LOCK) {
                try {
                    Map<String, Object> store = readStore();
                    List<Object> requests = ensureList(store, "emergencyRequests");
                    List<Object> hospitals = ensureList(store, "hospitals");
                    Map<String, Object> matched = findById(requests, reqId.trim());
                    if (matched == null) {
                        sendError(exchange, 404, "Request not found");
                        return;
                    }

                    String ownerHospitalId = resolveRequestHospitalId(matched, hospitals);
                    if (!canAccessHospital(user, ownerHospitalId)) {
                        sendError(exchange, 403, "You can update requests only for your assigned hospital");
                        return;
                    }
                    if (!isBlank(ownerHospitalId) && isBlank(asString(matched.get("hospitalId")))) {
                        matched.put("hospitalId", ownerHospitalId);
                    }

                    int needed = Math.max(1, asInt(matched.get("unitsNeeded"), 1));
                    int currentFulfilled = Math.min(needed, Math.max(0, asInt(matched.get("unitsFulfilled"), 0)));
                    int units;
                    if (req.containsKey("unitsFulfilled")) {
                        Integer requestedUnitsObj = asExactInt(req.get("unitsFulfilled"));
                        int requestedUnits = requestedUnitsObj == null ? -1 : requestedUnitsObj;
                        if (requestedUnits < 0 || requestedUnits > needed) {
                            sendError(exchange, 400, "unitsFulfilled must be between 0 and " + needed);
                            return;
                        }
                        units = requestedUnits;
                    } else {
                        units = "Fulfilled".equals(status) ? needed : currentFulfilled;
                    }

                    matched.put("status", status);
                    matched.put("unitsFulfilled", units);

                    writeStore(store);

                    Map<String, Object> resp = new LinkedHashMap<>();
                    resp.put("status", "SUCCESS");
                    resp.put("message", "Request " + reqId.trim() + " marked as " + status);
                    resp.put("request", matched);
                    sendJson(exchange, 200, resp);
                } catch (Exception ex) {
                    sendError(exchange, 500, "Failed to resolve request: " + ex.getMessage());
                }
            }
        }
    }

    // 13. Hospital Stock Updater Handler (/api/hospitals/stock)
    static class HospitalStockHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
                sendError(exchange, 405, "Method not allowed");
                return;
            }

            SessionUser user = authenticateRequest(exchange);
            if (user == null) {
                sendError(exchange, 401, "Staff or administrator sign-in required to update hospital stock.");
                return;
            }
            if (!isPrivileged(user)) {
                sendError(exchange, 403, "Only hospital staff or administrators can update hospital stock.");
                return;
            }

            String body = readBodyLimited(exchange, MAX_RECORD_BYTES);
            if (body == null) return;

            Map<String, Object> req;
            try {
                req = asMap(JsonCodec.parse(body));
            } catch (Exception ex) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }
            if (req == null) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }

            String hospitalId = asString(req.get("hospitalId"));
            String bloodGroup = asString(req.get("bloodGroup"));
            String component = asString(req.get("component"));
            Integer deltaObj = req.containsKey("delta") ? asExactInt(req.get("delta")) : null;

            if (isBlank(hospitalId) || !VALID_BLOOD_GROUPS.contains(bloodGroup) || !VALID_COMPONENTS.contains(component) || deltaObj == null) {
                sendError(exchange, 400, "Valid hospitalId, bloodGroup, component, and delta are required");
                return;
            }
            if (!canAccessHospital(user, hospitalId.trim())) {
                sendError(exchange, 403, "Hospital staff can update stock only for their assigned hospital");
                return;
            }
            if (Math.abs((long) deltaObj) > 100_000) {
                sendError(exchange, 400, "Stock adjustment is outside the allowed range");
                return;
            }

            synchronized (DB_LOCK) {
                try {
                    Map<String, Object> store = readStore();
                    List<Object> hospitals = ensureList(store, "hospitals");
                    Map<String, Object> hosp = findById(hospitals, hospitalId.trim());
                    if (hosp == null) {
                        sendError(exchange, 404, "Hospital not found");
                        return;
                    }

                    Map<String, Object> stock = asMap(hosp.get("stock"));
                    if (stock == null) {
                        stock = new LinkedHashMap<>();
                        hosp.put("stock", stock);
                    }
                    Map<String, Object> groupStock = asMap(stock.get(bloodGroup));
                    if (groupStock == null) {
                        groupStock = new LinkedHashMap<>();
                        groupStock.put("wholeBlood", 0);
                        groupStock.put("prbc", 0);
                        groupStock.put("platelets", 0);
                        groupStock.put("plasma", 0);
                        stock.put(bloodGroup, groupStock);
                    }

                    int currentVal = Math.max(0, asInt(groupStock.get(component), 0));
                    long adjusted = (long) currentVal + deltaObj;
                    if (adjusted < 0 || adjusted > 100_000) {
                        sendError(exchange, 400, "Stock cannot become negative or exceed 100000 units");
                        return;
                    }
                    int newVal = (int) adjusted;
                    groupStock.put(component, newVal);

                    writeStore(store);

                    Map<String, Object> resp = new LinkedHashMap<>();
                    resp.put("status", "SUCCESS");
                    resp.put("hospitalId", hospitalId);
                    resp.put("bloodGroup", bloodGroup);
                    resp.put("component", component);
                    resp.put("newUnits", newVal);
                    sendJson(exchange, 200, resp);
                } catch (Exception ex) {
                    sendError(exchange, 500, "Failed to update stock: " + ex.getMessage());
                }
            }
        }
    }

    // 14. Camp Slot Booking Handler (/api/camps/book)
    static class CampBookingHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            if (!"POST".equalsIgnoreCase(exchange.getRequestMethod())) {
                sendError(exchange, 405, "Method not allowed");
                return;
            }

            String body = readBodyLimited(exchange, MAX_RECORD_BYTES);
            if (body == null) return;

            Map<String, Object> req;
            try {
                req = asMap(JsonCodec.parse(body));
            } catch (Exception ex) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }
            if (req == null) {
                sendError(exchange, 400, "Invalid JSON payload");
                return;
            }

            String campId = asString(req.get("campId"));
            String donorName = asString(req.get("donorName"));
            String donorPhone = asString(req.get("donorPhone"));
            String normalizedPhone = normalizePhone(donorPhone);
            if (isBlank(campId) || isBlank(donorName) || isBlank(donorPhone)) {
                sendError(exchange, 400, "campId, attendee name, and phone number are required");
                return;
            }
            if (donorName.trim().length() > 100 || normalizedPhone.length() < 10 || normalizedPhone.length() > 15) {
                sendError(exchange, 400, "Enter a name under 100 characters and a valid phone number");
                return;
            }

            synchronized (DB_LOCK) {
                try {
                    Map<String, Object> store = readStore();
                    List<Object> camps = ensureList(store, "camps");
                    List<Object> bookings = ensureList(store, "campBookings");
                    Map<String, Object> camp = findById(camps, campId.trim());
                    if (camp == null) {
                        sendError(exchange, 404, "Camp not found");
                        return;
                    }

                    for (Object bookingObject : bookings) {
                        Map<String, Object> booking = asMap(bookingObject);
                        if (booking != null
                                && campId.trim().equals(asString(booking.get("campId")))
                                && normalizedPhone.equals(normalizePhone(asString(booking.get("donorPhone"))))) {
                            sendError(exchange, 409, "A slot has already been reserved for this camp with that phone number");
                            return;
                        }
                    }

                    int booked = Math.max(0, asInt(camp.get("slotsBooked"), 0));
                    int available = Math.max(0, asInt(camp.get("slotsAvailable"), 0));
                    if (booked >= available) {
                        sendError(exchange, 409, "Camp is already fully booked");
                        return;
                    }

                    Map<String, Object> newBooking = new LinkedHashMap<>();
                    newBooking.put("id", generateUniqueId("CBK-", bookings));
                    newBooking.put("campId", campId.trim());
                    newBooking.put("donorName", donorName.trim());
                    newBooking.put("donorPhone", donorPhone.trim());
                    newBooking.put("bookedAt", Instant.now().toString());
                    bookings.add(0, newBooking);

                    booked += 1;
                    camp.put("slotsBooked", booked);
                    writeStore(store);

                    Map<String, Object> resp = new LinkedHashMap<>();
                    resp.put("status", "SUCCESS");
                    resp.put("message", "Slot booked for camp " + campId);
                    resp.put("bookingId", newBooking.get("id"));
                    resp.put("slotsBooked", booked);
                    resp.put("slotsAvailable", available);
                    sendJson(exchange, 200, resp);
                } catch (Exception ex) {
                    sendError(exchange, 500, "Failed to book slot: " + ex.getMessage());
                }
            }
        }
    }

    // 15. Audit Log Handler (/api/audit)
    static class AuditHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;

            Map<String, Object> resp = new LinkedHashMap<>();
            resp.put("status", "SUCCESS");
            resp.put("timestamp", Instant.now().toString());
            resp.put("auditActive", true);
            sendJson(exchange, 200, resp);
        }
    }

    // 16. Schema / SQL File Handler (/api/schema)
    static class SchemaHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;

            File schemaFile = new File(BASE_DIR, "database" + File.separator + "schema.sql");
            if (schemaFile.exists()) {
                String sql = Files.readString(schemaFile.toPath(), StandardCharsets.UTF_8);
                sendResponse(exchange, 200, "text/plain; charset=utf-8", sql);
            } else {
                sendError(exchange, 404, "schema.sql not found");
            }
        }
    }

    // 17. Static Web File Handler
    static class StaticFileHandler implements HttpHandler {
        @Override
        public void handle(HttpExchange exchange) throws IOException {
            if (handlePreflight(exchange)) return;
            String method = exchange.getRequestMethod();
            if (!"GET".equalsIgnoreCase(method) && !"HEAD".equalsIgnoreCase(method)) {
                exchange.getResponseHeaders().set("Allow", "GET, HEAD, OPTIONS");
                sendError(exchange, 405, "Method not allowed");
                return;
            }

            String path = exchange.getRequestURI().getPath();
            if (path != null && (path.equals("/api") || path.startsWith("/api/"))) {
                sendError(exchange, 404, "API endpoint not found");
                return;
            }
            if (path == null || path.equals("/") || path.isEmpty()) {
                path = "/index.html";
            }
            if (path.startsWith("/")) {
                path = path.substring(1);
            }

            String normalizedSlashes = path.replace('\\', '/');
            if (normalizedSlashes.contains("\0") || normalizedSlashes.equals("..")
                    || normalizedSlashes.startsWith("../") || normalizedSlashes.endsWith("/..")
                    || normalizedSlashes.contains("/../")) {
                sendError(exchange, 403, "Access denied");
                return;
            }

            java.nio.file.Path basePath = BASE_DIR.getCanonicalFile().toPath().normalize();
            java.nio.file.Path resolvedPath = basePath.resolve(normalizedSlashes).normalize();
            if (!resolvedPath.startsWith(basePath)) {
                sendError(exchange, 403, "Access denied");
                return;
            }

            File canonicalTarget = resolvedPath.toFile().getCanonicalFile();
            java.nio.file.Path targetPath = canonicalTarget.toPath().normalize();
            if (!targetPath.startsWith(basePath)) {
                sendError(exchange, 403, "Access denied");
                return;
            }

            // SECURITY: Block direct web access to database JSON store backups, scripts, or server source files.
            String relLower = basePath.relativize(targetPath).toString().replace('\\', '/').toLowerCase(LocaleRoot());
            if ((relLower.startsWith("database/") && relLower.endsWith(".json"))
                    || relLower.endsWith(".json")
                    || relLower.endsWith(".java")
                    || relLower.endsWith(".class")
                    || relLower.endsWith(".ps1")
                    || relLower.endsWith(".md")
                    || relLower.endsWith(".sql")
                    || relLower.endsWith(".bat")) {
                sendError(exchange, 403, "Access denied");
                return;
            }

            File targetFile = canonicalTarget;
            if (!targetFile.exists() || targetFile.isDirectory()) {
                targetFile = basePath.resolve("index.html").toFile();
            }

            if (!targetFile.exists()) {
                sendResponse(exchange, 404, "text/html; charset=utf-8", "<h1>404 Not Found</h1>");
                return;
            }

            String mimeType = getMimeType(targetFile.getName());
            byte[] fileBytes = Files.readAllBytes(targetFile.toPath());
            addSecurityAndCorsHeaders(exchange);
            exchange.getResponseHeaders().set("Content-Type", mimeType);
            exchange.getResponseHeaders().set("Cache-Control", "no-cache");
            exchange.sendResponseHeaders(200, "HEAD".equalsIgnoreCase(method) ? -1 : fileBytes.length);
            try (OutputStream os = exchange.getResponseBody()) {
                if (!"HEAD".equalsIgnoreCase(method)) os.write(fileBytes);
            }
        }

        private String getMimeType(String fileName) {
            if (fileName.endsWith(".html")) return "text/html; charset=utf-8";
            if (fileName.endsWith(".css")) return "text/css; charset=utf-8";
            if (fileName.endsWith(".js")) return "application/javascript; charset=utf-8";
            if (fileName.endsWith(".json")) return "application/json; charset=utf-8";
            if (fileName.endsWith(".sql")) return "text/plain; charset=utf-8";
            if (fileName.endsWith(".png")) return "image/png";
            if (fileName.endsWith(".jpg") || fileName.endsWith(".jpeg")) return "image/jpeg";
            if (fileName.endsWith(".svg")) return "image/svg+xml";
            if (fileName.endsWith(".ico")) return "image/x-icon";
            return "application/octet-stream";
        }
    }

    // =====================================================================
    // HTTP & DATA HELPER METHODS
    // =====================================================================
    private static boolean handlePreflight(HttpExchange exchange) throws IOException {
        addSecurityAndCorsHeaders(exchange);
        if ("OPTIONS".equalsIgnoreCase(exchange.getRequestMethod())) {
            exchange.sendResponseHeaders(204, -1);
            exchange.close();
            return true;
        }
        return false;
    }

    private static String readBodyLimited(HttpExchange exchange, int maxBytes) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream(Math.min(maxBytes, 8192));
        byte[] chunk = new byte[8192];
        int total = 0;
        try (InputStream input = exchange.getRequestBody()) {
            while (true) {
                int read = input.read(chunk, 0, Math.min(chunk.length, maxBytes + 1 - total));
                if (read < 0) break;
                if (read == 0) continue;
                total += read;
                if (total > maxBytes) {
                    sendError(exchange, 413, "Payload exceeds allowed size limit");
                    return null;
                }
                buffer.write(chunk, 0, read);
            }
        }
        String text = buffer.toString(StandardCharsets.UTF_8).trim();
        if (text.isEmpty()) {
            sendError(exchange, 400, "Empty request body");
            return null;
        }
        return text;
    }

    private static void addSecurityAndCorsHeaders(HttpExchange exchange) {
        String origin = exchange.getRequestHeaders().getFirst("Origin");
        if ("http://localhost:8080".equalsIgnoreCase(origin)
                || "http://127.0.0.1:8080".equalsIgnoreCase(origin)) {
            exchange.getResponseHeaders().set("Access-Control-Allow-Origin", origin);
            exchange.getResponseHeaders().set("Vary", "Origin");
            exchange.getResponseHeaders().set("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
            exchange.getResponseHeaders().set("Access-Control-Allow-Headers", "Content-Type, Authorization, Accept, X-Requested-With, Origin");
            exchange.getResponseHeaders().set("Access-Control-Max-Age", "86400");
        }
        exchange.getResponseHeaders().set("X-Content-Type-Options", "nosniff");
        exchange.getResponseHeaders().set("X-Frame-Options", "SAMEORIGIN");
    }

    private static void sendJson(HttpExchange exchange, int statusCode, Object payload) throws IOException {
        sendResponse(exchange, statusCode, "application/json; charset=utf-8", JsonCodec.stringifyPretty(payload));
    }

    private static void sendError(HttpExchange exchange, int statusCode, String message) throws IOException {
        Map<String, Object> err = new LinkedHashMap<>();
        err.put("error", message);
        sendJson(exchange, statusCode, err);
    }

    private static void sendResponse(HttpExchange exchange, int statusCode, String contentType, String body) throws IOException {
        addSecurityAndCorsHeaders(exchange);
        byte[] bytes = body.getBytes(StandardCharsets.UTF_8);
        exchange.getResponseHeaders().set("Content-Type", contentType);
        exchange.sendResponseHeaders(statusCode, bytes.length);
        try (OutputStream os = exchange.getResponseBody()) {
            os.write(bytes);
        }
    }

    private static Map<String, Object> findById(List<Object> list, String id) {
        if (list == null || id == null) return null;
        for (Object item : list) {
            Map<String, Object> m = asMap(item);
            if (m != null && id.equals(asString(m.get("id")))) return m;
        }
        return null;
    }

    private static boolean idExists(List<Object> list, String id) {
        return findById(list, id) != null;
    }

    private static boolean isBlank(String s) {
        return s == null || s.trim().isEmpty();
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> asMap(Object o) {
        return (o instanceof Map) ? (Map<String, Object>) o : null;
    }

    @SuppressWarnings("unchecked")
    private static List<Object> asList(Object o) {
        return (o instanceof List) ? (List<Object>) o : null;
    }

    private static String asString(Object o) {
        return (o instanceof String) ? (String) o : null;
    }

    private static int asInt(Object o, int fallback) {
        if (o instanceof Number) return ((Number) o).intValue();
        if (o instanceof String) {
            try {
                return Integer.parseInt(((String) o).trim());
            } catch (NumberFormatException ignored) {
            }
        }
        return fallback;
    }

    private static Integer asExactInt(Object o) {
        if (o instanceof Number number) {
            double value = number.doubleValue();
            if (!Double.isFinite(value) || value != Math.rint(value)
                    || value < Integer.MIN_VALUE || value > Integer.MAX_VALUE) return null;
            return (int) value;
        }
        if (o instanceof String value) {
            try {
                return Integer.valueOf(value.trim());
            } catch (NumberFormatException ignored) {
            }
        }
        return null;
    }

    private static double asDouble(Object o, double fallback) {
        if (o instanceof Number) return ((Number) o).doubleValue();
        if (o instanceof String) {
            try {
                return Double.parseDouble(((String) o).trim());
            } catch (NumberFormatException ignored) {
            }
        }
        return fallback;
    }

    private static boolean asBool(Object o, boolean fallback) {
        if (o instanceof Boolean) return (Boolean) o;
        if (o instanceof String) return Boolean.parseBoolean((String) o);
        return fallback;
    }

    // =====================================================================
    // PURE-JAVA RECURSIVE-DESCENT JSON PARSER & PRETTY SERIALIZER
    // =====================================================================
    static final class JsonCodec {
        private final String src;
        private int pos;
        private int depth;

        private JsonCodec(String src) {
            this.src = src;
            this.pos = 0;
        }

        static Object parse(String text) {
            if (text == null) throw new IllegalArgumentException("Null JSON");
            String clean = text.startsWith("\uFEFF") ? text.substring(1) : text;
            JsonCodec parser = new JsonCodec(clean);
            Object val = parser.readValue();
            parser.skipWs();
            if (parser.pos < parser.src.length()) {
                throw new IllegalArgumentException("Unexpected trailing JSON content at index " + parser.pos);
            }
            return val;
        }

        static String stringifyPretty(Object val) {
            StringBuilder sb = new StringBuilder();
            writeValue(val, sb, 0);
            return sb.toString();
        }

        private void skipWs() {
            while (pos < src.length()) {
                char c = src.charAt(pos);
                if (c == ' ' || c == '\t' || c == '\r' || c == '\n') pos++;
                else break;
            }
        }

        private Object readValue() {
            skipWs();
            if (pos >= src.length()) throw new IllegalArgumentException("Unexpected end of JSON");
            char c = src.charAt(pos);
            boolean container = c == '{' || c == '[';
            if (container && ++depth > MAX_JSON_DEPTH) {
                depth--;
                throw new IllegalArgumentException("JSON nesting exceeds maximum depth of " + MAX_JSON_DEPTH);
            }
            try {
                return switch (c) {
                    case '{' -> readObject();
                    case '[' -> readArray();
                    case '"' -> readString();
                    case 't', 'f' -> readBoolean();
                    case 'n' -> readNull();
                    default -> {
                        if (c == '-' || (c >= '0' && c <= '9')) yield readNumber();
                        throw new IllegalArgumentException("Unexpected char '" + c + "' at index " + pos);
                    }
                };
            } finally {
                if (container) depth--;
            }
        }

        private Map<String, Object> readObject() {
            Map<String, Object> map = new LinkedHashMap<>();
            pos++; // '{'
            skipWs();
            if (pos < src.length() && src.charAt(pos) == '}') {
                pos++;
                return map;
            }
            while (true) {
                skipWs();
                if (pos >= src.length() || src.charAt(pos) != '"') {
                    throw new IllegalArgumentException("Expected object key at index " + pos);
                }
                String key = readString();
                skipWs();
                if (pos >= src.length() || src.charAt(pos) != ':') {
                    throw new IllegalArgumentException("Expected ':' after key at index " + pos);
                }
                pos++;
                Object val = readValue();
                map.put(key, val);
                skipWs();
                if (pos < src.length() && src.charAt(pos) == ',') {
                    pos++;
                    continue;
                }
                if (pos < src.length() && src.charAt(pos) == '}') {
                    pos++;
                    return map;
                }
                throw new IllegalArgumentException("Expected ',' or '}' in object at index " + pos);
            }
        }

        private List<Object> readArray() {
            List<Object> list = new ArrayList<>();
            pos++; // '['
            skipWs();
            if (pos < src.length() && src.charAt(pos) == ']') {
                pos++;
                return list;
            }
            while (true) {
                list.add(readValue());
                skipWs();
                if (pos < src.length() && src.charAt(pos) == ',') {
                    pos++;
                    continue;
                }
                if (pos < src.length() && src.charAt(pos) == ']') {
                    pos++;
                    return list;
                }
                throw new IllegalArgumentException("Expected ',' or ']' in array at index " + pos);
            }
        }

        private String readString() {
            pos++; // opening '"'
            StringBuilder sb = new StringBuilder();
            while (pos < src.length()) {
                char c = src.charAt(pos++);
                if (c == '"') return sb.toString();
                if (c == '\\') {
                    if (pos >= src.length()) throw new IllegalArgumentException("Unterminated escape");
                    char esc = src.charAt(pos++);
                    switch (esc) {
                        case '"' -> sb.append('"');
                        case '\\' -> sb.append('\\');
                        case '/' -> sb.append('/');
                        case 'b' -> sb.append('\b');
                        case 'f' -> sb.append('\f');
                        case 'n' -> sb.append('\n');
                        case 'r' -> sb.append('\r');
                        case 't' -> sb.append('\t');
                        case 'u' -> {
                            if (pos + 4 > src.length()) throw new IllegalArgumentException("Invalid unicode escape");
                            int code = Integer.parseInt(src.substring(pos, pos + 4), 16);
                            sb.append((char) code);
                            pos += 4;
                        }
                        default -> throw new IllegalArgumentException("Invalid escape '\\" + esc + "'");
                    }
                } else {
                    sb.append(c);
                }
            }
            throw new IllegalArgumentException("Unterminated string");
        }

        private Boolean readBoolean() {
            if (src.startsWith("true", pos)) {
                pos += 4;
                return Boolean.TRUE;
            }
            if (src.startsWith("false", pos)) {
                pos += 5;
                return Boolean.FALSE;
            }
            throw new IllegalArgumentException("Invalid boolean at index " + pos);
        }

        private Object readNull() {
            if (src.startsWith("null", pos)) {
                pos += 4;
                return null;
            }
            throw new IllegalArgumentException("Invalid null at index " + pos);
        }

        private Number readNumber() {
            int start = pos;
            if (src.charAt(pos) == '-') pos++;
            boolean isFloat = false;
            while (pos < src.length()) {
                char c = src.charAt(pos);
                if (c >= '0' && c <= '9') {
                    pos++;
                } else if (c == '.' || c == 'e' || c == 'E') {
                    isFloat = true;
                    pos++;
                    if ((c == 'e' || c == 'E') && pos < src.length() && (src.charAt(pos) == '+' || src.charAt(pos) == '-')) {
                        pos++;
                    }
                } else {
                    break;
                }
            }
            String numStr = src.substring(start, pos);
            if (isFloat) return Double.parseDouble(numStr);
            long l = Long.parseLong(numStr);
            if (l >= Integer.MIN_VALUE && l <= Integer.MAX_VALUE) return (int) l;
            return l;
        }

        @SuppressWarnings("unchecked")
        private static void writeValue(Object val, StringBuilder sb, int indent) {
            if (val == null) {
                sb.append("null");
            } else if (val instanceof Boolean || val instanceof Number) {
                sb.append(val.toString());
            } else if (val instanceof String) {
                writeString((String) val, sb);
            } else if (val instanceof Map) {
                Map<String, Object> map = (Map<String, Object>) val;
                if (map.isEmpty()) {
                    sb.append("{}");
                    return;
                }
                sb.append("{\n");
                int i = 0;
                for (Map.Entry<String, Object> e : map.entrySet()) {
                    appendIndent(sb, indent + 2);
                    writeString(e.getKey(), sb);
                    sb.append(": ");
                    writeValue(e.getValue(), sb, indent + 2);
                    if (++i < map.size()) sb.append(",");
                    sb.append("\n");
                }
                appendIndent(sb, indent);
                sb.append("}");
            } else if (val instanceof List) {
                List<Object> list = (List<Object>) val;
                if (list.isEmpty()) {
                    sb.append("[]");
                    return;
                }
                boolean primitivesOnly = true;
                for (Object item : list) {
                    if (item instanceof Map || item instanceof List) {
                        primitivesOnly = false;
                        break;
                    }
                }
                if (primitivesOnly && list.size() <= 8) {
                    sb.append("[");
                    for (int i = 0; i < list.size(); i++) {
                        if (i > 0) sb.append(", ");
                        writeValue(list.get(i), sb, indent);
                    }
                    sb.append("]");
                    return;
                }
                sb.append("[\n");
                for (int i = 0; i < list.size(); i++) {
                    appendIndent(sb, indent + 2);
                    writeValue(list.get(i), sb, indent + 2);
                    if (i + 1 < list.size()) sb.append(",");
                    sb.append("\n");
                }
                appendIndent(sb, indent);
                sb.append("]");
            } else {
                writeString(val.toString(), sb);
            }
        }

        private static void appendIndent(StringBuilder sb, int indent) {
            for (int i = 0; i < indent; i++) sb.append(' ');
        }

        private static void writeString(String s, StringBuilder sb) {
            sb.append('"');
            for (int i = 0; i < s.length(); i++) {
                char c = s.charAt(i);
                switch (c) {
                    case '"' -> sb.append("\\\"");
                    case '\\' -> sb.append("\\\\");
                    case '\b' -> sb.append("\\b");
                    case '\f' -> sb.append("\\f");
                    case '\n' -> sb.append("\\n");
                    case '\r' -> sb.append("\\r");
                    case '\t' -> sb.append("\\t");
                    default -> {
                        if (c < 0x20) {
                            sb.append(String.format("\\u%04x", (int) c));
                        } else {
                            sb.append(c);
                        }
                    }
                }
            }
            sb.append('"');
        }
    }
}
