(function () {
  function disableAutofill() {
    document.querySelectorAll('form').forEach(f => f.setAttribute('autocomplete', 'off'));

    document.querySelectorAll('input, textarea').forEach(el => {
      const type = (el.getAttribute('type') || 'text').toLowerCase();

      if (type === 'password') {
        el.setAttribute('autocomplete', 'new-password');
      } else if (['text', 'email', 'tel', 'number', 'search', 'url'].includes(type)) {
        el.setAttribute('autocomplete', 'off');
        el.setAttribute('autocorrect', 'off');
        el.setAttribute('autocapitalize', 'off');
        el.setAttribute('spellcheck', 'false');
      }
    });
  }

  // Səhifə hazır olanda və bir az sonra (dinamik pəncərələr üçün)
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      disableAutofill();
      setTimeout(disableAutofill, 800);
    });
  } else {
    disableAutofill();
    setTimeout(disableAutofill, 800);
  }

  // Dinamik açılan formalar üçün müşahidəçi
  const obs = new MutationObserver(() => disableAutofill());
  document.addEventListener('DOMContentLoaded', () => {
    obs.observe(document.body, { childList: true, subtree: true });
  });
})();
