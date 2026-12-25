/* Auth token-ı səhifəyə uyğun seçib bütün fetch sorğularına əlavə edir.
   Eyni brauzerdə müəllim/şagird/admin açıq olsa da tokenlər qarışmır. */
(function () {
  const originalFetch = window.fetch.bind(window);

  function pickToken() {
    const path = window.location.pathname;

    if (path.indexOf('/teacher') === 0 || path.indexOf('/teacher.') !== -1) {
      return localStorage.getItem('teacher_token') || localStorage.getItem('auth_token');
    }

    if (path.indexOf('/student') === 0 || path.indexOf('/student.') !== -1) {
      return localStorage.getItem('student_token') || localStorage.getItem('auth_token');
    }

    // Lövhə: hansı roldan açılıbsa, onun girişi
    if (path.indexOf('/whiteboard') === 0) {
      const asStudent = new URLSearchParams(window.location.search).get('role') === 'student';
      return localStorage.getItem(asStudent ? 'student_token' : 'teacher_token') || localStorage.getItem('auth_token');
    }

    if (path.indexOf('/yonetim') === 0 || path.indexOf('/admin') === 0) {
      return localStorage.getItem('admin_token') || localStorage.getItem('auth_token');
    }

    return localStorage.getItem('auth_token');
  }

  window.fetch = function (input, init) {
    const options = init ? { ...init } : {};
    const token = pickToken();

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
