/* Auth token-ı bütün fetch sorğularına avtomatik əlavə edir */
(function () {
  const originalFetch = window.fetch.bind(window);

  window.fetch = function (input, init) {
    const options = init ? { ...init } : {};
    const token = localStorage.getItem('auth_token');

    if (token) {
      const headers = new Headers(options.headers || {});
      if (!headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${token}`);
      }
      options.headers = headers;
    }

    return originalFetch(input, options);
  };
})();
