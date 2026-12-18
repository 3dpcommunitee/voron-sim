// Loaded by mainsail/index.html before Mainsail starts.
// It sends Mainsail's WebSocket and HTTP calls for "moonraker.sim" to the
// simulated Moonraker in the parent page (the simulator). Nothing goes on the network.
(function () {
  'use strict';
  var base = new URL('./', location.href).pathname;
  window.__MS_BASE = base;
  var HOST = 'moonraker.sim';

  function backend() {
    try { if (window.parent !== window && window.parent.__moonraker) return window.parent.__moonraker; } catch (e) { /* other origin */ }
    return null;
  }
  if (!backend()) {
    // Opened alone: go to the simulator, which shows Mainsail in a frame.
    location.replace(new URL('../index.html#mainsail', location.href).href);
    return;
  }
  function isSim(url) {
    try { return new URL(String(url), location.href).hostname === HOST; } catch (e) { return false; }
  }

  // no service worker: the page must always talk to the simulator
  if (navigator.serviceWorker) {
    try { navigator.serviceWorker.register = function () { return new Promise(function () {}); }; } catch (e) { /* read only */ }
  }

  // ---------------------------------------------------------------- WebSocket
  var RealWS = window.WebSocket;
  function SimSocket(url, protocols) {
    if (!isSim(url)) return new RealWS(url, protocols);
    var self = this;
    this.url = String(url);
    this.readyState = 0;
    this.protocol = '';
    this.extensions = '';
    this.binaryType = 'blob';
    this.bufferedAmount = 0;
    this.onopen = this.onmessage = this.onclose = this.onerror = null;
    this._ls = {};
    setTimeout(function () {
      var b = backend();
      if (!b || self.readyState !== 0) { self._fire('error', {}); self._close(1006); return; }
      self._id = b.connect(function (text) {
        if (self.readyState !== 1) return;
        setTimeout(function () { self._fire('message', { data: text }); }, 0);
      });
      self.readyState = 1;
      self._fire('open', {});
    }, 30);
  }
  SimSocket.CONNECTING = 0; SimSocket.OPEN = 1; SimSocket.CLOSING = 2; SimSocket.CLOSED = 3;
  SimSocket.prototype.CONNECTING = 0; SimSocket.prototype.OPEN = 1; SimSocket.prototype.CLOSING = 2; SimSocket.prototype.CLOSED = 3;
  SimSocket.prototype._fire = function (type, extra) {
    var ev = { type: type, target: this, currentTarget: this };
    for (var k in extra) ev[k] = extra[k];
    var h = this['on' + type];
    if (typeof h === 'function') { try { h.call(this, ev); } catch (e) { console.error(e); } }
    (this._ls[type] || []).slice().forEach(function (f) { try { f.call(this, ev); } catch (e) { console.error(e); } }, this);
  };
  SimSocket.prototype.addEventListener = function (t, f) { (this._ls[t] = this._ls[t] || []).push(f); };
  SimSocket.prototype.removeEventListener = function (t, f) { this._ls[t] = (this._ls[t] || []).filter(function (x) { return x !== f; }); };
  SimSocket.prototype.send = function (data) {
    if (this.readyState !== 1) throw new Error('WebSocket is not open');
    var b = backend();
    if (b) b.message(this._id, String(data));
  };
  SimSocket.prototype._close = function (code) {
    if (this.readyState === 3) return;
    var b = backend();
    if (b && this._id) b.disconnect(this._id);
    this.readyState = 3;
    this._fire('close', { code: code || 1000, reason: '', wasClean: true });
  };
  SimSocket.prototype.close = function (code) { var s = this; s.readyState = 2; setTimeout(function () { s._close(code); }, 0); };
  window.WebSocket = SimSocket;

  // ---------------------------------------------------------------- HTTP body
  function readBody(body) {
    if (body === undefined || body === null) return Promise.resolve(null);
    if (typeof body === 'string') return Promise.resolve(body);
    if (typeof FormData !== 'undefined' && body instanceof FormData) {
      var out = {}, jobs = [];
      body.forEach(function (v, k) {
        if (typeof v === 'string') out[k] = v;
        else jobs.push(v.text().then(function (t) { out[k] = { name: v.name, text: t, size: v.size }; }));
      });
      return Promise.all(jobs).then(function () { return out; });
    }
    if (body instanceof Blob) return body.text();
    if (body instanceof ArrayBuffer) return Promise.resolve(new TextDecoder().decode(body));
    if (body instanceof URLSearchParams) return Promise.resolve(body.toString());
    return Promise.resolve(String(body));
  }

  // ---------------------------------------------------------------- fetch
  var realFetch = window.fetch.bind(window);
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input);
    if (!isSim(url)) return realFetch(input, init);
    init = init || {};
    var method = (init.method || (input && input.method) || 'GET').toUpperCase();
    return readBody(init.body).then(function (b) { return backend().http(method, url, b); }).then(function (r) {
      return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.type } });
    });
  };

  // ---------------------------------------------------------------- downloads
  // Mainsail downloads a file with window.open(url). The simulated files are not on a server,
  // so get the file from the simulated Moonraker and save it as a download.
  var realOpen = window.open.bind(window);
  window.open = function (url) {
    var u = String(url || '');
    if (!isSim(u) || u.indexOf('/server/files/') < 0) return realOpen.apply(window, arguments);
    window.fetch(u).then(function (r) { return r.blob(); }).then(function (blob) {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = decodeURIComponent(u.split('?')[0].split('/').pop());
      document.body.appendChild(a); a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
    });
    return null;
  };

  // ---------------------------------------------------------------- XMLHttpRequest
  var RealXHR = window.XMLHttpRequest;
  function SimXHR() {
    this._real = null;
    this._ls = {};
    this._headers = {};
    this.readyState = 0;
    this.status = 0;
    this.statusText = '';
    this.response = null;
    this.responseText = '';
    this.responseURL = '';
    this.responseType = '';
    this.timeout = 0;
    this.withCredentials = false;
    var self = this;
    this.upload = { _ls: {}, addEventListener: function (t, f) { (this._ls[t] = this._ls[t] || []).push(f); }, removeEventListener: function () {} };
    this._fireUp = function (type, ev) {
      var u = self.upload, h = u['on' + type];
      if (typeof h === 'function') h.call(u, ev);
      (u._ls[type] || []).forEach(function (f) { f.call(u, ev); });
    };
  }
  var HANDLERS = ['onreadystatechange', 'onload', 'onloadend', 'onloadstart', 'onerror', 'onabort', 'ontimeout', 'onprogress'];
  SimXHR.prototype.open = function (method, url, async, user, pass) {
    this._method = String(method).toUpperCase();
    this._url = String(url);
    if (!isSim(url)) {
      var r = this._real = new RealXHR();
      var self = this;
      HANDLERS.forEach(function (h) { r[h] = function (ev) { self._sync(); if (typeof self[h] === 'function') return self[h].call(self, ev); }; });
      Object.keys(this._ls).forEach(function (t) { self._ls[t].forEach(function (f) { r.addEventListener(t, f); }); });
      Object.keys(this.upload._ls).forEach(function (t) { self.upload._ls[t].forEach(function (f) { r.upload.addEventListener(t, f); }); });
      ['onprogress', 'onload', 'onloadend', 'onerror'].forEach(function (h) { if (self.upload[h]) r.upload[h] = self.upload[h]; });
      r.open(method, url, async !== false, user, pass);
      return;
    }
    this.readyState = 1;
    this._fire('readystatechange');
  };
  SimXHR.prototype._sync = function () {
    var r = this._real;
    if (!r) return;
    this.readyState = r.readyState; this.status = r.status; this.statusText = r.statusText; this.responseURL = r.responseURL;
    try { this.response = r.response; } catch (e) { /* not ready */ }
    try { if (r.responseType === '' || r.responseType === 'text') this.responseText = r.responseText; } catch (e) { /* type */ }
  };
  SimXHR.prototype.setRequestHeader = function (k, v) { if (this._real) this._real.setRequestHeader(k, v); else this._headers[k] = v; };
  SimXHR.prototype.getResponseHeader = function (k) { if (this._real) return this._real.getResponseHeader(k); return /content-type/i.test(k) ? this._type : null; };
  SimXHR.prototype.getAllResponseHeaders = function () { if (this._real) return this._real.getAllResponseHeaders(); return this._type ? 'content-type: ' + this._type + '\r\n' : ''; };
  SimXHR.prototype.overrideMimeType = function (m) { if (this._real) this._real.overrideMimeType(m); };
  SimXHR.prototype.abort = function () { if (this._real) return this._real.abort(); this._aborted = true; this._fire('abort'); this._fire('loadend'); };
  SimXHR.prototype.addEventListener = function (t, f) { (this._ls[t] = this._ls[t] || []).push(f); if (this._real) this._real.addEventListener(t, f); };
  SimXHR.prototype.removeEventListener = function (t, f) { this._ls[t] = (this._ls[t] || []).filter(function (x) { return x !== f; }); if (this._real) this._real.removeEventListener(t, f); };
  SimXHR.prototype._fire = function (type, extra) {
    var ev = { type: type, target: this, currentTarget: this, lengthComputable: false, loaded: 0, total: 0 };
    for (var k in extra) ev[k] = extra[k];
    var h = this['on' + type];
    if (typeof h === 'function') { try { h.call(this, ev); } catch (e) { console.error(e); } }
    (this._ls[type] || []).slice().forEach(function (f) { try { f.call(this, ev); } catch (e) { console.error(e); } }, this);
  };
  SimXHR.prototype.send = function (body) {
    var self = this;
    if (this._real) {
      this._real.responseType = this.responseType;
      this._real.timeout = this.timeout;
      this._real.withCredentials = this.withCredentials;
      this._real.send(body);
      return;
    }
    readBody(body).then(function (b) {
      var size = b && b.file ? b.file.size : 0;
      if (size) {
        self._fireUp('loadstart', { lengthComputable: true, loaded: 0, total: size });
        self._fireUp('progress', { lengthComputable: true, loaded: size, total: size });
        self._fireUp('load', { lengthComputable: true, loaded: size, total: size });
      }
      return backend().http(self._method, self._url, b);
    }).then(function (r) {
      if (self._aborted) return;
      self.status = r.status;
      self.statusText = r.status < 300 ? 'OK' : 'Error';
      self._type = r.type;
      self.responseURL = self._url;
      var t = self.responseType;
      self.responseText = (t === '' || t === 'text') ? r.body : '';
      if (t === 'json') { try { self.response = JSON.parse(r.body); } catch (e) { self.response = null; } }
      else if (t === 'blob') self.response = new Blob([r.body], { type: r.type });
      else if (t === 'arraybuffer') self.response = new TextEncoder().encode(r.body).buffer;
      else self.response = r.body;
      self.readyState = 4;
      self._fire('readystatechange');
      self._fire('load', { lengthComputable: true, loaded: r.body.length, total: r.body.length });
      self._fire('loadend');
    }).catch(function (e) {
      console.error('moonraker shim', e);
      self.readyState = 4; self.status = 0;
      self._fire('readystatechange'); self._fire('error'); self._fire('loadend');
    });
  };
  SimXHR.UNSENT = 0; SimXHR.OPENED = 1; SimXHR.HEADERS_RECEIVED = 2; SimXHR.LOADING = 3; SimXHR.DONE = 4;
  SimXHR.prototype.UNSENT = 0; SimXHR.prototype.OPENED = 1; SimXHR.prototype.HEADERS_RECEIVED = 2; SimXHR.prototype.LOADING = 3; SimXHR.prototype.DONE = 4;
  window.XMLHttpRequest = SimXHR;
})();
