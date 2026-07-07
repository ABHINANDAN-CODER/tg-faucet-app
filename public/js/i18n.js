// Minimal i18n. Add languages by extending I18N.
const I18N = {
  en: {
    loading: 'Loading...', welcome: 'Welcome!',
    enter_email_hint: 'Enter your FaucetPay email address to receive instant crypto payments.',
    save_continue: 'Save & Continue', no_account: 'No FaucetPay account?',
    your_balance: 'Your Balance', paid_to: 'Paid to',
    total_earned: 'Total Earned', total_withdrawn: 'Total Withdrawn',
    earned_today: 'Earned Today', total_claims: 'Total Claims',
    daily_bonus: 'Daily Bonus', streak: 'Streak', claim: 'Claim', claimed: 'Claimed ✓',
    lucky_wheel: 'Lucky Wheel', spins_left: 'Spins left', spin: 'SPIN',
    live_activity: 'Live Activity', leaderboard: 'Leaderboard',
    top_earners: 'Earners', top_referrers: 'Referrers',
    free_faucet: 'Free Faucet', claims_today: 'Claims today',
    next_claim_in: 'until next claim', claim_now: 'CLAIM NOW',
    ptc_title: 'Paid To Click', ptc_hint: 'Watch ads for the required time and get paid instantly.',
    shortlinks: 'Shortlinks', completed_today: 'Completed today',
    offerwalls: 'Offerwalls', offerwall_earned: 'Offerwall earnings',
    referrals: 'Referrals', ref_commission: "Earn commission from every referral's earnings",
    total: 'Total', today: 'Today', earned: 'Earned',
    badges: 'Badges', statistics: 'Statistics',
    payment_history: 'Payments', earning_history: 'Earnings',
    change_email: 'Change email', notifications: 'Notifications',
    cancel: 'Cancel', collect_reward: 'Collect Reward',
    nav_home: 'Home', nav_faucet: 'Faucet', nav_links: 'Links', nav_offers: 'Offers', nav_profile: 'Profile',
    no_ads: 'No ads available right now. Check back later!',
    no_links: 'No shortlinks available right now.',
    no_offers: 'No offerwalls available right now.',
    watch: 'Watch', visit: 'Visit', done_today: 'Done today',
    copied: 'Copied!', wheel_win: 'You won', wheel_lose: 'No luck this time!',
    reward_sent: 'sent to your FaucetPay!'
  },
  es: {
    loading: 'Cargando...', welcome: '¡Bienvenido!',
    enter_email_hint: 'Ingresa tu correo de FaucetPay para recibir pagos cripto instantáneos.',
    save_continue: 'Guardar y Continuar', no_account: '¿Sin cuenta FaucetPay?',
    your_balance: 'Tu Saldo', paid_to: 'Pagado a',
    total_earned: 'Total Ganado', total_withdrawn: 'Total Retirado',
    earned_today: 'Ganado Hoy', total_claims: 'Reclamos Totales',
    daily_bonus: 'Bono Diario', streak: 'Racha', claim: 'Reclamar', claimed: 'Reclamado ✓',
    lucky_wheel: 'Rueda de la Suerte', spins_left: 'Giros restantes', spin: 'GIRAR',
    live_activity: 'Actividad en Vivo', leaderboard: 'Clasificación',
    top_earners: 'Ganadores', top_referrers: 'Referidores',
    free_faucet: 'Faucet Gratis', claims_today: 'Reclamos hoy',
    next_claim_in: 'hasta el próximo reclamo', claim_now: 'RECLAMAR AHORA',
    ptc_title: 'Pago Por Clic', ptc_hint: 'Mira anuncios el tiempo requerido y cobra al instante.',
    shortlinks: 'Enlaces Cortos', completed_today: 'Completados hoy',
    offerwalls: 'Muros de Ofertas', offerwall_earned: 'Ganancias de ofertas',
    referrals: 'Referidos', ref_commission: 'Gana comisión de las ganancias de tus referidos',
    total: 'Total', today: 'Hoy', earned: 'Ganado',
    badges: 'Insignias', statistics: 'Estadísticas',
    payment_history: 'Pagos', earning_history: 'Ganancias',
    change_email: 'Cambiar correo', notifications: 'Notificaciones',
    cancel: 'Cancelar', collect_reward: 'Cobrar Recompensa',
    nav_home: 'Inicio', nav_faucet: 'Faucet', nav_links: 'Enlaces', nav_offers: 'Ofertas', nav_profile: 'Perfil',
    no_ads: 'No hay anuncios disponibles. ¡Vuelve más tarde!',
    no_links: 'No hay enlaces disponibles ahora.',
    no_offers: 'No hay muros de ofertas ahora.',
    watch: 'Ver', visit: 'Visitar', done_today: 'Hecho hoy',
    copied: '¡Copiado!', wheel_win: 'Ganaste', wheel_lose: '¡Sin suerte esta vez!',
    reward_sent: '¡enviado a tu FaucetPay!'
  },
  ru: {
    loading: 'Загрузка...', welcome: 'Добро пожаловать!',
    enter_email_hint: 'Введите ваш email FaucetPay для мгновенных крипто-выплат.',
    save_continue: 'Сохранить', no_account: 'Нет аккаунта FaucetPay?',
    your_balance: 'Ваш Баланс', paid_to: 'Выплаты на',
    total_earned: 'Всего Заработано', total_withdrawn: 'Всего Выведено',
    earned_today: 'Заработано Сегодня', total_claims: 'Всего Клеймов',
    daily_bonus: 'Ежедневный Бонус', streak: 'Серия', claim: 'Получить', claimed: 'Получено ✓',
    lucky_wheel: 'Колесо Удачи', spins_left: 'Осталось вращений', spin: 'КРУТИТЬ',
    live_activity: 'Активность', leaderboard: 'Рейтинг',
    top_earners: 'Заработок', top_referrers: 'Рефералы',
    free_faucet: 'Бесплатный Кран', claims_today: 'Клеймов сегодня',
    next_claim_in: 'до следующего клейма', claim_now: 'ПОЛУЧИТЬ',
    ptc_title: 'Оплата за Клик', ptc_hint: 'Смотрите рекламу и получайте оплату мгновенно.',
    shortlinks: 'Короткие Ссылки', completed_today: 'Выполнено сегодня',
    offerwalls: 'Офферволлы', offerwall_earned: 'Заработок с офферов',
    referrals: 'Рефералы', ref_commission: 'Получайте комиссию с заработка рефералов',
    total: 'Всего', today: 'Сегодня', earned: 'Заработано',
    badges: 'Значки', statistics: 'Статистика',
    payment_history: 'Выплаты', earning_history: 'Заработок',
    change_email: 'Сменить email', notifications: 'Уведомления',
    cancel: 'Отмена', collect_reward: 'Забрать Награду',
    nav_home: 'Главная', nav_faucet: 'Кран', nav_links: 'Ссылки', nav_offers: 'Офферы', nav_profile: 'Профиль',
    no_ads: 'Сейчас нет доступной рекламы.',
    no_links: 'Сейчас нет доступных ссылок.',
    no_offers: 'Сейчас нет офферволлов.',
    watch: 'Смотреть', visit: 'Перейти', done_today: 'Готово',
    copied: 'Скопировано!', wheel_win: 'Вы выиграли', wheel_lose: 'Не повезло!',
    reward_sent: 'отправлено на FaucetPay!'
  },
  hi: {
    loading: 'लोड हो रहा है...', welcome: 'स्वागत है!',
    enter_email_hint: 'तुरंत क्रिप्टो भुगतान पाने के लिए अपना FaucetPay ईमेल दर्ज करें।',
    save_continue: 'सहेजें और जारी रखें', no_account: 'FaucetPay खाता नहीं है?',
    your_balance: 'आपका बैलेंस', paid_to: 'भुगतान',
    total_earned: 'कुल कमाई', total_withdrawn: 'कुल निकासी',
    earned_today: 'आज की कमाई', total_claims: 'कुल क्लेम',
    daily_bonus: 'दैनिक बोनस', streak: 'स्ट्रीक', claim: 'क्लेम', claimed: 'क्लेम हो गया ✓',
    lucky_wheel: 'लकी व्हील', spins_left: 'बचे स्पिन', spin: 'घुमाएं',
    live_activity: 'लाइव गतिविधि', leaderboard: 'लीडरबोर्ड',
    top_earners: 'कमाई', top_referrers: 'रेफरल',
    free_faucet: 'फ्री फॉसेट', claims_today: 'आज के क्लेम',
    next_claim_in: 'अगले क्लेम तक', claim_now: 'अभी क्लेम करें',
    ptc_title: 'क्लिक पर भुगतान', ptc_hint: 'विज्ञापन देखें और तुरंत भुगतान पाएं।',
    shortlinks: 'शॉर्टलिंक', completed_today: 'आज पूर्ण',
    offerwalls: 'ऑफरवॉल', offerwall_earned: 'ऑफरवॉल कमाई',
    referrals: 'रेफरल', ref_commission: 'हर रेफरल की कमाई से कमीशन पाएं',
    total: 'कुल', today: 'आज', earned: 'कमाया',
    badges: 'बैज', statistics: 'आंकड़े',
    payment_history: 'भुगतान', earning_history: 'कमाई',
    change_email: 'ईमेल बदलें', notifications: 'सूचनाएं',
    cancel: 'रद्द करें', collect_reward: 'इनाम लें',
    nav_home: 'होम', nav_faucet: 'फॉसेट', nav_links: 'लिंक', nav_offers: 'ऑफर', nav_profile: 'प्रोफाइल',
    no_ads: 'अभी कोई विज्ञापन उपलब्ध नहीं है।',
    no_links: 'अभी कोई शॉर्टलिंक उपलब्ध नहीं है।',
    no_offers: 'अभी कोई ऑफरवॉल उपलब्ध नहीं है।',
    watch: 'देखें', visit: 'जाएं', done_today: 'आज पूर्ण',
    copied: 'कॉपी हो गया!', wheel_win: 'आप जीते', wheel_lose: 'इस बार किस्मत नहीं!',
    reward_sent: 'आपके FaucetPay पर भेजा गया!'
  }
};

let currentLang = localStorage.getItem('lang') || 'en';

function t(key) {
  return (I18N[currentLang] && I18N[currentLang][key]) || I18N.en[key] || key;
}

function applyI18n() {
  document.querySelectorAll('[data-i18n]').forEach((el) => {
    el.textContent = t(el.getAttribute('data-i18n'));
  });
}

function setLang(lang) {
  if (!I18N[lang]) lang = 'en';
  currentLang = lang;
  localStorage.setItem('lang', lang);
  applyI18n();
}
