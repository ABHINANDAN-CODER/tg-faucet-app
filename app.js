// cPanel Node.js Selector (Phusion Passenger) startup file.
// In cPanel -> Setup Node.js App, set "Application startup file" to: app.js
// Passenger injects its own listening socket, so server.listen() in server.js
// works unchanged.
require('./server.js');
