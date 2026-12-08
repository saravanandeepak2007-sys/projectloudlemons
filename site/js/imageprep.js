/* imageprep.js - turns whatever the phone picked into (1) a JPEG of at most 2000 px / ~3.5 MB and (2) a small thumbnail.
   Done on the phone, so uploads are small and fast, and HEIC photos from iPhones become normal JPEGs.
   If a browser cannot read a file (some HEIC on Android/desktop Chrome) it says so and skips only that file. */
(function (g) {
  var LL = g.LL = g.LL || {};
  var MAX_SIDE = 2000, MAX_BYTES = 3.5 * 1024 * 1024, THUMB_SIDE = 320, THUMB_MAX = 100 * 1024, MAX_INPUT = 60 * 1024 * 1024;

  function decode(file) {
    var tryBitmap = function (opts) { return g.createImageBitmap(file, opts); };
    if (g.createImageBitmap) return tryBitmap({ imageOrientation: 'from-image' }).catch(function () { return tryBitmap(); }).catch(viaImg);
    return viaImg();
    function viaImg() { return new Promise(function (res, rej) { var u = URL.createObjectURL(file), im = new Image(); im.onload = function () { URL.revokeObjectURL(u); res(im); }; im.onerror = function () { URL.revokeObjectURL(u); rej(new Error('decode')); }; im.src = u; }); }
  }
  function toJpeg(src, w, h, side, q, maxBytes) {
    var sc = Math.min(1, side / Math.max(w, h)), cw = Math.max(1, Math.round(w * sc)), ch = Math.max(1, Math.round(h * sc));
    var cv = document.createElement('canvas'); cv.width = cw; cv.height = ch; var cx = cv.getContext('2d'); cx.fillStyle = '#fff'; cx.fillRect(0, 0, cw, ch); cx.drawImage(src, 0, 0, cw, ch);
    function once(qq) { return new Promise(function (res, rej) { cv.toBlob(function (b) { b ? res(b) : rej(new Error('encode')); }, 'image/jpeg', qq); }); }
    return (function loop(qq) { return once(qq).then(function (b) { return (b.size > maxBytes && qq > 0.45) ? loop(qq - 0.12) : b; }); })(q);
  }
  function b64(buf) { var u = new Uint8Array(buf), s = '', i; for (i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return g.btoa(s); }

  /* resolves { bytes: ArrayBuffer, thumb: base64, name, fp } or rejects with an Error whose message is safe to show */
  LL.prepImage = function (file) {
    if (!file || file.size > MAX_INPUT) return Promise.reject(new Error('This file is too big.'));
    if (file.type && !/^image\//.test(file.type) && !/\.(heic|heif|jpe?g|png|webp)$/i.test(file.name || '')) return Promise.reject(new Error('This is not a photo.'));
    return decode(file).then(function (img) {
      var w = img.width || img.naturalWidth, h = img.height || img.naturalHeight; if (!w || !h) throw new Error('decode');
      return toJpeg(img, w, h, MAX_SIDE, 0.86, MAX_BYTES).then(function (main) {
        return toJpeg(img, w, h, THUMB_SIDE, 0.7, THUMB_MAX).then(function (th) {
          if (img.close) img.close();
          return Promise.all([main.arrayBuffer(), th.arrayBuffer()]).then(function (a) {
            return { bytes: a[0], thumb: b64(a[1]), name: String(file.name || 'photo.jpg').replace(/\.[^.]+$/, '') + '.jpg', fp: [file.name, file.size, file.lastModified].join('|') };
          });
        });
      });
    }).catch(function (e) { throw new Error(e && /too big|not a photo/.test(e.message) ? e.message : 'This photo format cannot be read by your browser. Try another photo.'); });
  };
})(window);
