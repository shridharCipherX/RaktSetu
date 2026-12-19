# Automated Browser Test via Chrome DevTools Protocol (CDP)
$ErrorActionPreference = "Stop"

$chromePath = "C:\Program Files\Google\Chrome\Application\chrome.exe"
$tempDir = Join-Path $env:TEMP "chrome_cdp_profile_$((Get-Date).Ticks)"
New-Item -ItemType Directory -Path $tempDir -Force | Out-Null

$chromeProc = Start-Process -FilePath $chromePath -ArgumentList @(
    "--headless=new",
    "--remote-debugging-port=9222",
    "--user-data-dir=`"$tempDir`"",
    "--disable-gpu",
    "http://localhost:8080"
) -PassThru

Start-Sleep -Seconds 3

try {
    $tabs = Invoke-RestMethod -Uri "http://localhost:9222/json"
    $pageTab = $tabs | Where-Object { $_.type -eq "page" -and $_.url -like "*localhost:8080*" } | Select-Object -First 1
    if (-not $pageTab) {
        $pageTab = $tabs[0]
    }

    $wsUrl = $pageTab.webSocketDebuggerUrl
    Write-Output "Connecting to Chrome CDP WebSocket: $wsUrl"

    $ws = New-Object System.Net.WebSockets.ClientWebSocket
    $cts = New-Object System.Threading.CancellationTokenSource(15000)
    $uri = New-Object System.Uri($wsUrl)
    $connectTask = $ws.ConnectAsync($uri, $cts.Token)
    $connectTask.Wait()

    function Send-CdpCommand($commandObj) {
        $json = $commandObj | ConvertTo-Json -Compress
        $bytes = [System.Text.Encoding]::UTF_8.GetBytes($json)
        $segment = New-Object System.ArraySegment[byte]($bytes, 0, $bytes.Length)
        $ws.SendAsync($segment, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, [System.Threading.CancellationToken]::None).Wait()

        $buffer = New-Object byte[] 65536
        $stream = New-Object System.IO.MemoryStream
        do {
            $recvSegment = New-Object System.ArraySegment[byte]($buffer, 0, $buffer.Length)
            $res = $ws.ReceiveAsync($recvSegment, [System.Threading.CancellationToken]::None)
            $res.Wait()
            $stream.Write($buffer, 0, $res.Result.Count)
        } while (-not $res.Result.EndOfMessage)

        $respBytes = $stream.ToArray()
        $respStr = [System.Text.Encoding]::UTF_8.GetString($respBytes)
        return ($respStr | ConvertFrom-Json)
    }

    # Enable Page and Runtime
    Send-CdpCommand @{ id = 1; method = "Page.enable"; params = @{} } | Out-Null
    Send-CdpCommand @{ id = 2; method = "Runtime.enable"; params = @{} } | Out-Null

    Start-Sleep -Seconds 2

    # Step 1: Open Donor Registration Modal and fill the form
    Write-Output "`n[Browser] Step 1: Opening Donor Registration Form & filling details..."
    $scriptFill = @"
(() => {
    // Open modal
    PortalApp.openDonorModal();
    
    // Fill inputs
    document.getElementById('regFullName').value = 'Kavya Ramanathan';
    document.getElementById('regBloodGroup').value = 'O+';
    document.getElementById('regPhone').value = '+91 98765 11223';
    document.getElementById('regCity').value = 'Metro City';
    document.getElementById('regAge').value = '29';
    document.getElementById('regWeight').value = '60';
    document.getElementById('regLastDonated').value = '2026-06-15';
    document.getElementById('regHealthy').checked = true;
    document.getElementById('regNoTattoo').checked = true;
    document.getElementById('regEmergencyCall').checked = true;

    return {
        modalOpened: !document.getElementById('donorModal').classList.contains('hidden'),
        nameSet: document.getElementById('regFullName').value,
        groupSet: document.getElementById('regBloodGroup').value,
        ageSet: document.getElementById('regAge').value
    };
})()
"@
    $fillResult = Send-CdpCommand @{ id = 3; method = "Runtime.evaluate"; params = @{ expression = $scriptFill; returnByValue = $true } }
    Write-Output "Form Pre-fill Result: $($fillResult.result.result.value | ConvertTo-Json -Compress)"

    # Step 2: Trigger Form Submit
    Write-Output "`n[Browser] Step 2: Submitting Registration Form via actual browser DOM event..."
    $scriptSubmit = @"
(async () => {
    const form = document.getElementById('donorRegisterForm');
    const submitBtn = form.querySelector('button[type="submit"]');
    
    // Create and dispatch submit event
    const submitEvt = new Event('submit', { cancelable: true, bubbles: true });
    form.dispatchEvent(submitEvt);
    return 'SUBMIT_DISPATCHED';
})()
"@
    $subResult = Send-CdpCommand @{ id = 4; method = "Runtime.evaluate"; params = @{ expression = $scriptSubmit; awaitPromise = $true; returnByValue = $true } }
    Write-Output "Submit Event: $($subResult.result.result.value)"

    # Wait 3 seconds for server fetch to complete and QR code to generate
    Start-Sleep -Seconds 3

    # Step 3: Check Result in Browser DOM
    Write-Output "`n[Browser] Step 3: Inspecting UI for Digital Donor Pass..."
    $scriptCheck = @"
(() => {
    const cardModal = document.getElementById('cardModal');
    const isCardVisible = cardModal && !cardModal.classList.contains('hidden');
    const donorName = document.getElementById('cardDonorName')?.textContent;
    const donorId = document.getElementById('cardDonorId')?.textContent;
    const bloodGroup = document.getElementById('cardBloodGroup')?.textContent;
    const badge = document.getElementById('cardBadgeLabel')?.textContent;
    const qrChildren = document.getElementById('qrcode')?.children.length;

    return {
        cardVisible: isCardVisible,
        cardDonorName: donorName,
        cardDonorId: donorId,
        cardBloodGroup: bloodGroup,
        cardBadge: badge,
        hasQRCode: (qrChildren > 0)
    };
})()
"@
    $checkResult = Send-CdpCommand @{ id = 5; method = "Runtime.evaluate"; params = @{ expression = $scriptCheck; returnByValue = $true } }
    $cardInfo = $checkResult.result.result.value
    Write-Output "Browser Donor Card Result: $($cardInfo | ConvertTo-Json -Compress)"

    # Step 4: Capture Screenshot
    Write-Output "`n[Browser] Step 4: Capturing browser screenshot..."
    $ssResult = Send-CdpCommand @{ id = 6; method = "Page.captureScreenshot"; params = @{ format = "png" } }
    if ($ssResult.result.data) {
        $ssBytes = [System.Convert]::FromBase64String($ssResult.result.data)
        $ssPath = "database/browser_test_donor_pass.png"
        [System.IO.File]::WriteAllBytes($ssPath, $ssBytes)
        Write-Output "Screenshot saved to $ssPath ($($ssBytes.Length) bytes)"
    }

    $ws.CloseAsync([System.Net.WebSockets.WebSocketCloseStatus]::NormalClosure, "Done", [System.Threading.CancellationToken]::None).Wait()

    # Step 5: Verify on Server Disk
    Write-Output "`n[Server] Step 5: Verifying persistent disk store in database/db_store.json..."
    $diskStore = Get-Content "database/db_store.json" -Raw | ConvertFrom-Json
    $savedDonor = $diskStore.donors | Where-Object { $_.fullName -eq "Kavya Ramanathan" }

    if ($savedDonor) {
        Write-Output "SUCCESS: Donor 'Kavya Ramanathan' ($($savedDonor.bloodGroup)) successfully saved in db_store.json!"
        Write-Output "Donor Record: ID=$($savedDonor.id), Age=$($savedDonor.age), Weight=$($savedDonor.weight), LastDonated=$($savedDonor.lastDonated), Badge=$($savedDonor.badge)"
    } else {
        Write-Output "FAILURE: Donor 'Kavya Ramanathan' was not found in db_store.json!"
    }

} finally {
    Stop-Process -Id $chromeProc.Id -Force -ErrorAction SilentlyContinue
    Remove-Item -Path $tempDir -Recurse -Force -ErrorAction SilentlyContinue
}
