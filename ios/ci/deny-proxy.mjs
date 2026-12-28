import http from 'node:http'

// Never open an upstream socket. The job checks the CONNECT receipt for each launch.
const server = http.createServer((request, response) => {
  response.writeHead(403, { Connection: 'close' }).end()
})
server.on('connect', (request, socket) => {
  console.log('DENY ' + request.url)
  socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n')
})
server.listen(18443, '127.0.0.1', () => console.log('READY'))
