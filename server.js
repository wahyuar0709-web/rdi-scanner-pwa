const express = require('express');
const path = require('path');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.disable('x-powered-by');

app.use(
  express.static(path.resolve(__dirname), {
    dotfiles: 'ignore',
    index: 'index.html',
    setHeaders(res, filePath) {
      if (filePath.endsWith(`${path.sep}sw.js`) || filePath.endsWith(`${path.sep}index.html`)) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);

app.listen(PORT, HOST, () => {
  console.log(`RDI Scanner PWA listening on http://${HOST}:${PORT}`);
});
