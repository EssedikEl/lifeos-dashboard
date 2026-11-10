// js/theme.js

function setTheme(themeName) {
  // 1. Save preference
  localStorage.setItem('lifeos_theme', themeName);
  
  // 2. Apply to HTML tag
  if (themeName === 'default') {
    document.documentElement.removeAttribute('data-theme');
  } else {
    document.documentElement.setAttribute('data-theme', themeName);
  }

  // 3. Re-render current page so charts pick up the new colors
  if (typeof renderActivePage === 'function') {
    renderActivePage();
  }
  
  if (typeof showToast === 'function') {
    showToast(`Theme changed to ${themeName === 'default' ? 'Dark' : themeName}`, 'success');
  }
}

// Apply theme immediately on load (before DOM content to avoid flash)
(function initTheme() {
  const savedTheme = localStorage.getItem('lifeos_theme');
  if (savedTheme && savedTheme !== 'default') {
    document.documentElement.setAttribute('data-theme', savedTheme);
  }
})();