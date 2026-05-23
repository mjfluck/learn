$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add('http://localhost:8080/')
$listener.Start()
Write-Host 'Server running at http://localhost:8080'
$baseDir = Split-Path $PWD -Parent
Write-Host "Serving from: $baseDir"

while ($listener.IsListening) {
    $context = $listener.GetContext()
    $request = $context.Request
    $response = $context.Response
    
    try {
        $path = $request.Url.LocalPath
        Write-Host "Request: $path"
        
        if ($path -eq '/') {
            $path = '/webapp/index.html'
        }
        
        $filePath = Join-Path $baseDir $path.TrimStart('/')
        Write-Host "File path: $filePath"
        
        if (-not (Test-Path $filePath)) {
            Write-Host "File not found: $filePath"
            $response.StatusCode = 404
            $response.Close()
            continue
        }
        
        $fileInfo = Get-Item $filePath
        $fileSize = $fileInfo.Length
        Write-Host "File size: $fileSize"
        
        $contentType = 'text/html'
        if ($filePath -match '\.js$') {
            $contentType = 'application/javascript'
        } elseif ($filePath -match '\.css$') {
            $contentType = 'text/css'
        } elseif ($filePath -match '\.json$') {
            $contentType = 'application/json'
        } elseif ($filePath -match '\.mp4$') {
            $contentType = 'video/mp4'
        }
        
        $response.ContentType = $contentType
        $response.AddHeader('Accept-Ranges', 'bytes')
        
        $rangeHeader = $request.Headers['Range']
        if ($rangeHeader) {
            Write-Host "Range: $rangeHeader"
            $matches = [regex]::Match($rangeHeader, 'bytes=(\d+)-(\d+)?')
            $start = [long]$matches.Groups[1].Value
            $end = $fileSize - 1
            if ($matches.Groups[2].Success) {
                $end = [long]$matches.Groups[2].Value
            }
            
            $response.StatusCode = 206
            $response.AddHeader('Content-Range', "bytes $start-$end/$fileSize")
            $length = $end - $start + 1
            $response.ContentLength64 = $length
            
            $fileStream = [System.IO.File]::OpenRead($filePath)
            $fileStream.Seek($start, [System.IO.SeekOrigin]::Begin) | Out-Null
            $buffer = New-Object byte[] 4096
            $bytesRead = 0
            $totalRead = 0
            
            while ($totalRead -lt $length) {
                $bytesToRead = [Math]::Min($buffer.Length, $length - $totalRead)
                $bytesRead = $fileStream.Read($buffer, 0, $bytesToRead)
                if ($bytesRead -eq 0) { break }
                $response.OutputStream.Write($buffer, 0, $bytesRead)
                $totalRead += $bytesRead
            }
            $fileStream.Close()
        } else {
            $response.ContentLength64 = $fileSize
            $content = [System.IO.File]::ReadAllBytes($filePath)
            $response.OutputStream.Write($content, 0, $content.Length)
        }
    } catch {
        Write-Host "Error: $_"
        $response.StatusCode = 500
    }
    
    $response.Close()
}