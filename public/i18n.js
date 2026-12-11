// RepetitorAI - Çoxdillilik (AZ / RU / EN) və Gecə / Gündüz (Dark/Light) Sistemi

const TRANSLATIONS = {
  az: {
    app_title: "RepetitorAI",
    app_subtitle: "Müəllim və Repetitor İdarəetmə Sistemi",
    dark_mode: "Gecə Rejimi",
    light_mode: "Gündüz Rejimi",
    login_title: "Giriş Paneli",
    username: "İstifadəçi Adı (Nikneym)",
    password: "Şifrə (Parol)",
    login_btn: "Daxil Ol",
    logout: "Çıxış",
    tab_photo: "📚 Tapşırıq və Kitabxana Yarat",
    tab_groups: "👥 Qruplar və Şagirdlər",
    tab_chat: "💬 Şagirdlərlə Çat",
    tab_results: "📊 İmtahan Nəticələri & Əlyazmalar",
    tab_reports: "📲 Valideynə WhatsApp Hesabatı",
    my_groups: "Mənim Qruplarım",
    new_group: "+ Yeni Qrup",
    new_student: "+ Yeni Şagird",
    new_teacher: "+ Yeni Müəllim",
    students_list: "Qeydiyyatdakı Şagirdlər",
    days: "Dərs Günləri",
    time: "Saat",
    tuition_fee: "Təhsil Haqqı",
    monthly: "Aylıq",
    per_lesson: "Dərs sayı ilə",
    student_count: "Şagird Sayı",
    admin_title: "Super-Admin Paneli",
    teacher_title: "Müəllim Kabineti",
    student_title: "Şagird Portalı",
    draw_canvas: "✍️ Ekranda Əllə Yaz",
    upload_notebook: "📷 Dəftər Fotosu",
    submit_exam: "Cavabları Təsdiqlə və Yoxla",
    exam_done: "İmtahan Yoxlanıldı!",
    ai_feedback: "Süni İntellekt Rəyi",
    ask_teacher: "Müəllimə Sual Yaz",
    send: "Göndər",
    save: "Yadda Saxla",
    cancel: "İmtina"
  },
  ru: {
    app_title: "RepetitorAI",
    app_subtitle: "Система Управления для Репетиторов",
    dark_mode: "Ночной Режим",
    light_mode: "Дневной Режим",
    login_title: "Панель Входа",
    username: "Имя Пользователя (Никнейм)",
    password: "Пароль",
    login_btn: "Войти",
    logout: "Выйти",
    tab_photo: "📸 Задание по Фото",
    tab_groups: "👥 Группы и Ученики",
    tab_chat: "💬 Чат с Учениками",
    tab_results: "📊 Результаты и Рукописи",
    tab_reports: "📲 Отчет Родителю в WhatsApp",
    my_groups: "Мои Группы",
    new_group: "+ Новая Группа",
    new_student: "+ Новый Ученик",
    new_teacher: "+ Новый Учитель",
    students_list: "Зарегистрированные Ученики",
    days: "Дни Занятий",
    time: "Время",
    tuition_fee: "Оплата",
    monthly: "Ежемесячно",
    per_lesson: "За занятие",
    student_count: "Кол-во учеников",
    admin_title: "Панель Супер-Админа",
    teacher_title: "Кабинет Преподавателя",
    student_title: "Портал Ученика",
    draw_canvas: "✍️ Писать на Экране",
    upload_notebook: "📷 Фото Тетради",
    submit_exam: "Сдать и Проверить",
    exam_done: "Экзамен Проверен!",
    ai_feedback: "Отзыв ИИ",
    ask_teacher: "Написать Учителю",
    send: "Отправить",
    save: "Сохранить",
    cancel: "Отмена"
  },
  en: {
    app_title: "RepetitorAI",
    app_subtitle: "Tutor & Education Management Platform",
    dark_mode: "Dark Mode",
    light_mode: "Light Mode",
    login_title: "Login Panel",
    username: "Username / Nickname",
    password: "Password",
    login_btn: "Sign In",
    logout: "Sign Out",
    tab_photo: "📸 Photo to Assignment",
    tab_groups: "👥 Groups & Students",
    tab_chat: "💬 Student Chat",
    tab_results: "📊 Results & Handwriting",
    tab_reports: "📲 Parent WhatsApp Report",
    my_groups: "My Groups",
    new_group: "+ New Group",
    new_student: "+ New Student",
    new_teacher: "+ New Teacher",
    students_list: "Enrolled Students",
    days: "Schedule Days",
    time: "Time",
    tuition_fee: "Tuition Fee",
    monthly: "Monthly",
    per_lesson: "Per lesson",
    student_count: "Student Count",
    admin_title: "Super-Admin Panel",
    teacher_title: "Teacher Dashboard",
    student_title: "Student Portal",
    draw_canvas: "✍️ Write on Screen",
    upload_notebook: "📷 Notebook Photo",
    submit_exam: "Submit & Grade Exam",
    exam_done: "Exam Evaluated!",
    ai_feedback: "AI Evaluation",
    ask_teacher: "Ask Teacher",
    send: "Send",
    save: "Save",
    cancel: "Cancel"
  }
};

// Mövcud dil və mövzu
let currentLang = localStorage.getItem('app_lang') || 'az';
let currentTheme = localStorage.getItem('app_theme') || 'light';

function initThemeAndLang() {
  // Theme tətbiqi
  applyTheme(currentTheme);

  // Dil tətbiqi
  applyLanguage(currentLang);
}

function toggleTheme() {
  currentTheme = currentTheme === 'light' ? 'dark' : 'light';
  localStorage.setItem('app_theme', currentTheme);
  applyTheme(currentTheme);
}

function applyTheme(theme) {
  if (theme === 'dark') {
    document.documentElement.classList.add('dark');
    document.body.classList.add('dark-mode');
  } else {
    document.documentElement.classList.remove('dark');
    document.body.classList.remove('dark-mode');
  }
  const themeBtn = document.getElementById('themeToggleBtn');
  if (themeBtn) {
    themeBtn.innerHTML = theme === 'dark' ? '☀️ Gündüz' : '🌙 Gecə';
  }
}

function changeLanguage(lang) {
  if (!TRANSLATIONS[lang]) return;
  currentLang = lang;
  localStorage.setItem('app_lang', lang);

  // Bütün səhifəni tam tərcümə etmək üçün Google Translate cookie-si
  setGoogleTranslateCookie(lang);

  // Səhifəni yenilə ki, bütün mətn (dinamik hissələr də) tərcümə olunsun
  location.reload();
}

function setGoogleTranslateCookie(lang) {
  const value = lang === 'az' ? '' : `/az/${lang}`;
  const host = location.hostname;

  document.cookie = `googtrans=${value};path=/`;
  document.cookie = `googtrans=${value};path=/;domain=${host}`;
  document.cookie = `googtrans=${value};path=/;domain=.${host}`;
}

function loadGoogleTranslate() {
  if (document.getElementById('google_translate_element')) return;

  const holder = document.createElement('div');
  holder.id = 'google_translate_element';
  holder.style.display = 'none';
  document.body.appendChild(holder);

  window.googleTranslateElementInit = function () {
    new google.translate.TranslateElement({
      pageLanguage: 'az',
      includedLanguages: 'ru,en',
      autoDisplay: false
    }, 'google_translate_element');
  };

  const script = document.createElement('script');
  script.src = 'https://translate.google.com/translate_a/element.js?cb=googleTranslateElementInit';
  document.body.appendChild(script);
}

function t(key) {
  const dict = TRANSLATIONS[currentLang] || TRANSLATIONS.az;
  return dict[key] || key;
}

function applyLanguage(lang) {
  const dict = TRANSLATIONS[lang] || TRANSLATIONS.az;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const key = el.getAttribute('data-i18n');
    if (dict[key]) {
      el.innerText = dict[key];
    }
  });

  const langSelect = document.getElementById('langSelect');
  if (langSelect) langSelect.value = lang;
}

document.addEventListener('DOMContentLoaded', () => {
  setGoogleTranslateCookie(currentLang);
  initThemeAndLang();

  if (currentLang !== 'az') {
    loadGoogleTranslate();
  }
});
