var express = require('express');
var app = express();

app.use('/assets', express.static('src/assets'))
app.use('/js', express.static('src/js'))
app.use('/css', express.static('src/css'))

app.get('/', function (req, res) {
  res.sendFile('src/index.html' , { root: __dirname })
});

app.listen(8000, function () {
  console.log('Example app listening on port 8000!');
});