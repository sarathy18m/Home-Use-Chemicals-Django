import { pickText, UI_TEXT } from './i18n.js';
import { icon } from './icons.js';
import { parseVoiceCommand, speakProductSummary, speakText } from './voice.js';
import {
  apiAdminDeleteFeedback,
  apiAdminDeleteOrder,
  apiAdminDeleteProduct,
  apiAdminDeleteUser,
  apiAdminForceLogoutUser,
  apiAdminGetFeedback,
  apiAdminGetOrders,
  apiAdminGetUsers,
  apiAdminMarkFeedbackRead,
  apiAdminSaveProduct,
  apiAdminSaveSettings,
  apiAdminUpdateOrderStatus,
  apiAdminVerify,
  apiGetCurrentUser,
  apiGetMyOrders,
  apiGetProducts,
  apiGetStore,
  apiLoginUser,
  apiLogoutUser,
  apiPlaceOrder,
  apiRateProduct,
  apiRegisterUser,
  apiSubmitFeedback,
} from './api.js';

const IMAGE_CHOICES = [
  { label: 'Phenoil Bottle', value: '/images/chem-phenoil.svg' },
  { label: 'Soap Oil Can', value: '/images/chem-soap-oil.svg' },
  { label: 'Cleaning Acid', value: '/images/chem-acid.svg' },
  { label: 'Bleaching Powder', value: '/images/chem-bleaching.svg' },
  { label: 'Bleaching Water', value: '/images/chem-bleaching-water.svg' },
];

const QUICK_PROMPTS = [
  { en: 'Show all 5 product prices', ta: '5 பொருட்களின் விலை என்ன?' },
  { en: 'Can I mix Acid and Bleaching?', ta: 'ஆசிட் மற்றும் பிளீச்சிங் கலக்கலாமா?' },
  { en: 'Where is your shop / pickup address?', ta: 'உங்கள் கடை / வீட்டு முகவரி எங்கே?' },
  { en: 'Which is best for floor cleaning?', ta: 'தரை துடைக்க எது சிறந்தது?' },
];

const state = {
  langMode: 'en',
  settings: null,
  products: [],
  loading: true,
  search: '',
  selectedCategory: 'All',
  onlyInStock: false,
  selectedVariants: {},
  cart: [],
  currentUser: null,
  activeProductId: null,
  activeModalVariantId: '',
  isListening: false,
  voiceFeedback: '',
  recognition: null,
  recentOrderBanner: null,

  // Login page state
  loginMode: 'register',
  loginName: '',
  loginPhone: '',
  loginPassword: '',
  loginSubmitting: false,
  loginError: '',

  // Drawers
  isCartOpen: false,
  cartForm: {
    customerName: '',
    customerPhone: '',
    deliveryZoneId: '',
    customerAddress: '',
    notes: '',
  },
  cartSubmitting: false,
  cartError: '',
  cartConfirmation: null,

  isMyOrdersOpen: false,
  myOrders: [],
  myOrdersLoading: false,

  isAssistantOpen: false,
  aiInput: '',
  aiListening: false,
  aiMessages: [],

  // Feedback state
  feedbackForm: {
    customerName: '',
    phone: '',
    productId: '',
    rating: 5,
    message: '',
  },
  feedbackSubmitting: false,
  feedbackSuccess: '',
  feedbackError: '',

  // Admin modal state
  isAdminOpen: false,
  adminPinInput: '',
  verifiedPin: null,
  adminAuthError: '',
  adminTab: 'products',
  adminFeedbackList: [],
  adminOrdersList: [],
  adminUsersSummary: { loggedInCount: 0, totalCount: 0, loggedInUsers: [], allUsers: [] },
  adminOrderFilter: 'all',
  adminStatusBanner: '',
  quickEdits: {},
  editingProduct: null,
  isNewProduct: false,
  settingsForm: null,
};

function esc(val) {
  return String(val ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function t(en, ta) {
  return pickText(state.langMode, en, ta);
}

function getActiveVariant(product) {
  const chosenId = state.selectedVariants[product.id];
  return product.variants.find((v) => v.id === chosenId) || product.variants[0];
}

function syncQuickEditsFromProducts() {
  const next = {};
  for (const p of state.products) {
    next[p.id] = {
      stockStatus: p.stockStatus,
      price: p.variants[0]?.price ?? 0,
      stockCount: p.variants[0]?.stockCount ?? 0,
    };
  }
  state.quickEdits = next;
}

function syncUserDefaults() {
  if (state.currentUser) {
    if (!state.cartForm.customerName) state.cartForm.customerName = state.currentUser.name;
    if (!state.cartForm.customerPhone) state.cartForm.customerPhone = state.currentUser.phone;
    if (!state.feedbackForm.customerName) state.feedbackForm.customerName = state.currentUser.name;
    if (!state.feedbackForm.phone) state.feedbackForm.phone = state.currentUser.phone;
  }
  const zones = state.settings?.deliveryZones || [];
  if (!state.cartForm.deliveryZoneId && zones.length > 0) {
    state.cartForm.deliveryZoneId = zones[1]?.id || zones[0].id || 'home-pickup';
  }
}

async function fetchAllData() {
  try {
    const [storeData, prodData, user] = await Promise.all([
      apiGetStore(),
      apiGetProducts(),
      apiGetCurrentUser(),
    ]);
    state.settings = storeData;
    state.products = prodData;
    state.currentUser = user;
    syncQuickEditsFromProducts();
    syncUserDefaults();
  } finally {
    state.loading = false;
    render();
  }
}

function addToCart(product, variant) {
  if (!variant || product.stockStatus === 'out_of_stock' || variant.stockCount <= 0) return;
  const existing = state.cart.find(
    (i) => i.product.id === product.id && i.variant.id === variant.id,
  );
  if (existing) {
    existing.quantity += 1;
  } else {
    state.cart.push({ product, variant, quantity: 1 });
  }
}

function updateCartQty(productId, variantId, delta) {
  state.cart = state.cart
    .map((i) =>
      i.product.id === productId && i.variant.id === variantId
        ? { ...i, quantity: i.quantity + delta }
        : i,
    )
    .filter((i) => i.quantity > 0);
  render();
}

function removeCartItem(productId, variantId) {
  state.cart = state.cart.filter(
    (i) => !(i.product.id === productId && i.variant.id === variantId),
  );
  render();
}

function getFilteredProducts() {
  const q = state.search.trim().toLowerCase();
  return state.products.filter((p) => {
    if (state.selectedCategory !== 'All' && p.categoryEn !== state.selectedCategory) return false;
    if (state.onlyInStock && p.stockStatus === 'out_of_stock') return false;
    if (!q) return true;
    const hay = `${p.nameEn} ${p.nameTa} ${p.categoryEn} ${p.categoryTa} ${p.descriptionEn} ${p.descriptionTa} ${p.variants
      .map((v) => `${v.labelEn} ${v.labelTa}`)
      .join(' ')}`.toLowerCase();
    return hay.includes(q);
  });
}

function getCategories() {
  const map = new Map();
  for (const p of state.products) {
    if (!map.has(p.categoryEn)) map.set(p.categoryEn, p.categoryTa);
  }
  return Array.from(map.entries()).map(([en, ta]) => ({ en, ta }));
}

function toggleVoiceSearch() {
  if (state.isListening) {
    state.recognition?.stop();
    state.isListening = false;
    render();
    return;
  }

  const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRec) {
    state.voiceFeedback = t(
      'Voice recognition is supported in Chrome/Edge mobile & desktop browsers. You can also use the AI Assistant.',
      'குரல் தேடல் Chrome / Edge உலாவிகளில் செயல்படும். AI உதவியாளரையும் பயன்படுத்தலாம்.',
    );
    render();
    return;
  }

  const rec = new SpeechRec();
  state.recognition = rec;
  rec.lang = state.langMode === 'ta' ? 'ta-IN' : 'en-IN';
  rec.interimResults = false;
  rec.maxAlternatives = 1;

  state.isListening = true;
  state.voiceFeedback = t(UI_TEXT.listeningLabel.en, UI_TEXT.listeningLabel.ta);
  render();

  rec.onresult = (event) => {
    const spoken = event.results[0]?.[0]?.transcript || '';
    state.isListening = false;
    if (!spoken) {
      render();
      return;
    }

    const parsed = parseVoiceCommand(spoken, state.products);
    state.search = parsed.searchTerm;

    if (parsed.matchedProduct && parsed.matchedVariant) {
      if (parsed.shouldAdd) {
        addToCart(parsed.matchedProduct, parsed.matchedVariant);
        const msg = t(
          `Added "${parsed.matchedProduct.nameEn} (${parsed.matchedVariant.labelEn})" from your voice: "${spoken}"`,
          `உங்கள் குரல் மூலம் "${parsed.matchedProduct.nameTa} (${parsed.matchedVariant.labelTa})" சேர்க்கப்பட்டது`,
        );
        state.voiceFeedback = msg;
        speakText(msg, state.langMode === 'ta' ? 'ta-IN' : 'en-IN');
      } else {
        const msg = t(
          `Showing "${parsed.matchedProduct.nameEn}" (${parsed.matchedVariant.labelEn} — ₹${parsed.matchedVariant.price})`,
          `காட்டுகிறது: "${parsed.matchedProduct.nameTa}" (${parsed.matchedVariant.labelTa} — ₹${parsed.matchedVariant.price})`,
        );
        state.voiceFeedback = msg;
        speakText(msg, state.langMode === 'ta' ? 'ta-IN' : 'en-IN');
      }
    } else {
      state.voiceFeedback = t(`Searched for: "${spoken}"`, `தேடியது: "${spoken}"`);
    }
    render();
  };

  rec.onerror = () => {
    state.isListening = false;
    state.voiceFeedback = t(
      'Could not hear clearly. Tap Voice and try again.',
      'தெளிவாகக் கேட்கவில்லை. மீண்டும் குரல் பொத்தானை அழுத்தவும்.',
    );
    render();
  };

  rec.onend = () => {
    if (state.isListening) {
      state.isListening = false;
      render();
    }
  };

  rec.start();
}

function generateAIReply(query) {
  const q = query.toLowerCase();

  if (q.includes('price') || q.includes('all') || q.includes('விலை') || q.includes('என்ன')) {
    const listText = state.products
      .map((p) => {
        const v = p.variants[0];
        const name = t(p.nameEn, p.nameTa);
        const pack = v ? t(v.labelEn, v.labelTa) : '';
        return `${name} (${pack}): ₹${v?.price ?? '-'}`;
      })
      .join(' | ');
    return { text: listText };
  }

  if (
    (q.includes('mix') || q.includes('கலக்க')) &&
    (q.includes('acid') || q.includes('bleach') || q.includes('ஆசிட்') || q.includes('பிளீச்சிங்'))
  ) {
    return {
      text: t(
        'NEVER mix Acid with Bleaching Powder or Bleaching Water! Mixing them releases toxic gas. Use Acid separately for toilet/tile stains and Bleaching Powder/Water separately for sanitizing.',
        'எச்சரிக்கை: ஆசிட் உடன் பிளீச்சிங் பவுடர் அல்லது பிளீச்சிங் வாட்டரை ஒருபோதும் கலக்காதீர்கள்! அது நச்சு வாயுவை உருவாக்கும். தனித்தனியாகப் பயன்படுத்தவும்.',
      ),
    };
  }

  if (
    q.includes('shop') ||
    q.includes('address') ||
    q.includes('location') ||
    q.includes('delivery') ||
    q.includes('attur') ||
    q.includes('rasipuram') ||
    q.includes('கடை') ||
    q.includes('முகவரி') ||
    q.includes('டெலிவரி') ||
    q.includes('ஆத்தூர்')
  ) {
    const addr = state.settings
      ? t(state.settings.pickupAddressEn, state.settings.pickupAddressTa)
      : 'Attur Home Location';
    return {
      text: t(
        `We do NOT have a separate commercial shop — we supply directly from our home in Attur (${addr}). Delivery is available to Attur Bus Stand, Attur to Rasipuram Kootroad, and other places in Attur.`,
        `எங்களுக்கு தனி கடை கிடையாது — ஆத்தூரில் உள்ள எங்கள் வீட்டிலிருந்தே (${addr}) நேரடியாக விற்பனை செய்கிறோம். ஆத்தூர் பேருந்து நிலையம், ஆத்தூர்-ராசிபுரம் கூட்ரோடு மற்றும் ஆத்தூர் பகுதிகளுக்கு டெலிவரி உண்டு.`,
      ),
    };
  }

  const voiceMatch = parseVoiceCommand(query, state.products);
  if (voiceMatch.matchedProduct) {
    const p = voiceMatch.matchedProduct;
    const v = voiceMatch.matchedVariant || p.variants[0];
    const stockInfo =
      p.stockStatus === 'out_of_stock'
        ? t('Currently out of stock.', 'தற்போது கையிருப்பு இல்லை.')
        : t(
            `In stock! Delivery in ${p.deliveryDaysInStock}.`,
            `கையிருப்பில் உள்ளது! ${p.deliveryDaysInStock} நாட்களில் டெலிவரி.`,
          );

    return {
      text: t(
        `${p.nameEn} (${v?.labelEn ?? ''}) — ₹${v?.price ?? ''}. ${p.usageEn} ${stockInfo}`,
        `${p.nameTa} (${v?.labelTa ?? ''}) — ₹${v?.price ?? ''}. ${p.usageTa} ${stockInfo}`,
      ),
      recommendedProduct: p,
    };
  }

  if (q.includes('floor') || q.includes('mop') || q.includes('தரை')) {
    const p = state.products.find((x) => x.id === 'chem-phenoil');
    return {
      text: t(
        'For daily floor mopping and germ protection, our Phenoil (1 Litre — ₹50) is best. Mix 20–30ml in half a bucket of water.',
        'தினசரி தரை துடைக்க எங்கள் பினாயில் (1 லிட்டர் — ₹50) சிறந்தது. அரை வாளி தண்ணீரில் 20–30 மி.லி கலந்து பயன்படுத்தவும்.',
      ),
      recommendedProduct: p,
    };
  }

  return {
    text: t(
      'Ask me about Phenoil (₹50), Soap Oil (₹50), Acid (₹60), Bleaching Water (₹50), Bleaching Powder (0.5kg ₹30), safety tips, or Attur delivery!',
      'பினாயில் (₹50), சோப் ஆயில் (₹50), ஆசிட் (₹60), பிளீச்சிங் வாட்டர் (₹50), பிளீச்சிங் பவுடர் (0.5kg ₹30), அல்லது ஆத்தூர் டெலிவரி பற்றி கேளுங்கள்!',
    ),
  };
}

function sendAIMessage(customQuery) {
  const query = (customQuery ?? state.aiInput).trim();
  if (!query) return;
  const reply = generateAIReply(query);
  state.aiMessages.push(
    { id: `${Date.now()}-u`, role: 'user', text: query },
    {
      id: `${Date.now()}-b`,
      role: 'assistant',
      text: reply.text,
      recommendedProduct: reply.recommendedProduct,
    },
  );
  if (!customQuery) state.aiInput = '';
  render();
  const box = document.getElementById('ai-messages-box');
  if (box) box.scrollTop = box.scrollHeight;
}

function ensureAIWelcome() {
  if (state.aiMessages.length === 0) {
    state.aiMessages.push({
      id: 'welcome',
      role: 'assistant',
      text: t(
        'Vanakkam! Ask me in English or Tamil about Phenoil (₹50), Soap Oil (₹50), Acid (₹60), Bleaching Water (₹50), Bleaching Powder (0.5kg ₹30), or Attur delivery.',
        'வணக்கம்! பினாயில் (₹50), சோப் ஆயில் (₹50), ஆசிட் (₹60), பிளீச்சிங் வாட்டர் (₹50), பிளீச்சிங் பவுடர் (0.5kg ₹30) மற்றும் ஆத்தூர் டெலிவரி பற்றி என்னிடம் கேட்கலாம்.',
      ),
    });
  }
}

async function loadOwnerData(pin) {
  const [fb, ord, usr] = await Promise.all([
    apiAdminGetFeedback(pin),
    apiAdminGetOrders(pin),
    apiAdminGetUsers(pin),
  ]);
  state.adminFeedbackList = fb;
  state.adminOrdersList = ord;
  state.adminUsersSummary = usr;
  render();
}

function flashAdminBanner(msg) {
  state.adminStatusBanner = msg;
  render();
  window.setTimeout(() => {
    state.adminStatusBanner = '';
    render();
  }, 2500);
}

// ==================== RENDER HELPERS ====================

function renderLanguageToggle() {
  return `
    <div class="inline-flex items-center rounded-full border border-slate-200 bg-slate-100 p-0.5 text-xs font-semibold" title="Switch Language: English / தமிழ்">
      ${icon('languages', 'mx-1.5 hidden h-3.5 w-3.5 text-slate-500 sm:block')}
      <button type="button" data-action="set-lang" data-lang="en" class="rounded-full px-3 py-1 transition-all ${state.langMode === 'en' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">English</button>
      <button type="button" data-action="set-lang" data-lang="ta" class="rounded-full px-3 py-1 transition-all ${state.langMode === 'ta' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">தமிழ்</button>
    </div>
  `;
}

function renderLoginGate() {
  const brandName = state.settings
    ? t(state.settings.brandNameEn, state.settings.brandNameTa)
    : 'Attur Home Care Chemicals';

  return `
    <div class="flex min-h-screen flex-col bg-gradient-to-br from-emerald-50 via-slate-50 to-sky-50">
      <header class="border-b border-slate-200 bg-white/90 px-4 py-3 backdrop-blur-md sm:px-6">
        <div class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <div class="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-700 text-sm font-extrabold text-white">AH</div>
            <div>
              <h1 class="text-sm font-extrabold text-slate-900 sm:text-base">${esc(brandName)}</h1>
              <p class="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                ${icon('mapPin', 'h-3 w-3')}
                ${esc(t('Direct Home Supply · Attur', 'வீட்டிலிருந்தே நேரடி விற்பனை · ஆத்தூர்'))}
              </p>
            </div>
          </div>
          <div class="flex items-center gap-2">
            ${renderLanguageToggle()}
            <button type="button" data-action="open-admin" class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">
              ${icon('settings', 'h-3.5 w-3.5')}
              ${esc(t('Owner', 'உரிமையாளர்'))}
            </button>
          </div>
        </div>
      </header>

      <main class="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-8">
        <div class="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-lg">
          <div class="bg-gradient-to-br from-emerald-800 to-teal-900 p-6 text-white">
            <div class="flex items-center justify-between">
              <span class="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold">
                ${icon('shieldCheck', 'h-3.5 w-3.5 text-emerald-200')}
                ${esc(t('Step 1 · Customer Sign In', 'படி 1 · வாடிக்கையாளர் உள்நுழைவு'))}
              </span>
              <button type="button" data-action="listen-login" class="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/25">
                ${icon('volume2', 'h-3.5 w-3.5')}
                ${esc(t('Listen', 'கேள்'))}
              </button>
            </div>
            <h2 class="mt-3 text-2xl font-extrabold">
              ${esc(
                state.loginMode === 'register'
                  ? t('Sign Up to Enter Store', 'கடைக்குள் செல்ல பதிவு செய்யுங்கள்')
                  : t('Login to Enter Store', 'கடைக்குள் செல்ல உள்நுழையவும்'),
              )}
            </h2>
            <p class="mt-1 text-xs leading-relaxed text-emerald-100">
              ${esc(
                t(
                  'Complete login below to view Phenoil, Soap Oil, Acid, Bleaching Powder & Bleaching Water prices and place WhatsApp orders.',
                  'பினாயில், சோப் ஆயில், ஆசிட், பிளீச்சிங் பவுடர் மற்றும் பிளீச்சிங் வாட்டர் விலைகளைப் பார்க்கவும் ஆர்டர் செய்யவும் கீழே உள்நுழையவும்.',
                ),
              )}
            </p>
          </div>

          <div class="grid grid-cols-2 border-b border-slate-200 bg-slate-50 p-1.5">
            <button type="button" data-action="login-tab" data-mode="register" class="inline-flex items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-bold transition-all ${state.loginMode === 'register' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">
              ${icon('userPlus', 'h-3.5 w-3.5')}
              ${esc(t('New Customer', 'புதிய வாடிக்கையாளர்'))}
            </button>
            <button type="button" data-action="login-tab" data-mode="login" class="inline-flex items-center justify-center gap-1.5 rounded-2xl py-2.5 text-xs font-bold transition-all ${state.loginMode === 'login' ? 'bg-white text-emerald-800 shadow-xs' : 'text-slate-600 hover:text-slate-900'}">
              ${icon('logIn', 'h-3.5 w-3.5')}
              ${esc(t('Existing Login', 'ஏற்கனவே பதிவு'))}
            </button>
          </div>

          <form id="login-form" class="space-y-4 p-6">
            ${
              state.loginMode === 'register'
                ? `
              <div>
                <label class="mb-1 block text-xs font-bold text-slate-700">${esc(t('Your Full Name *', 'உங்கள் முழு பெயர் *'))}</label>
                <div class="relative">
                  <span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400">${icon('user', 'h-4 w-4')}</span>
                  <input id="login-name" type="text" required value="${esc(state.loginName)}" placeholder="${esc(t('e.g. Karthik S', 'எ.கா. கார்த்திக்'))}" class="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-3.5 pl-9 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none" />
                </div>
              </div>`
                : ''
            }
            <div>
              <label class="mb-1 block text-xs font-bold text-slate-700">${esc(t('Mobile Number *', 'மொபைல் எண் *'))}</label>
              <div class="relative">
                <span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400">${icon('phone', 'h-4 w-4')}</span>
                <input id="login-phone" type="tel" required value="${esc(state.loginPhone)}" placeholder="9876543210" class="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-3.5 pl-9 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none" />
              </div>
            </div>
            <div>
              <label class="mb-1 block text-xs font-bold text-slate-700">${esc(t('Password / PIN *', 'கடவுச்சொல் / PIN *'))}</label>
              <div class="relative">
                <span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400">${icon('lock', 'h-4 w-4')}</span>
                <input id="login-password" type="password" required minlength="4" value="${esc(state.loginPassword)}" placeholder="${esc(t('Minimum 4 characters', 'குறைந்தது 4 எழுத்துக்கள்'))}" class="w-full rounded-xl border border-slate-300 bg-slate-50 py-2.5 pr-3.5 pl-9 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none" />
              </div>
            </div>
            ${state.loginError ? `<div class="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-800">${esc(state.loginError)}</div>` : ''}
            <button type="submit" ${state.loginSubmitting ? 'disabled' : ''} class="flex w-full items-center justify-center gap-2 rounded-xl bg-emerald-700 py-3 text-sm font-bold text-white shadow-xs transition-colors hover:bg-emerald-800 disabled:opacity-50">
              ${state.loginMode === 'login' ? icon('logIn', 'h-4 w-4') : icon('userPlus', 'h-4 w-4')}
              ${esc(
                state.loginSubmitting
                  ? t('Entering Store...', 'உள்ளே செல்கிறது...')
                  : state.loginMode === 'login'
                    ? t('Login & Open Store', 'உள்நுழைந்து கடைக்குச் செல்லவும்')
                    : t('Create Account & Open Store', 'பதிவு செய்து கடைக்குச் செல்லவும்'),
              )}
            </button>
          </form>
        </div>
      </main>
    </div>
  `;
}

function renderProductCard(product) {
  const activeVariant = getActiveVariant(product);
  if (!activeVariant) return '';

  const isUnavailable = product.stockStatus === 'out_of_stock' || activeVariant.stockCount <= 0;
  const isLowStock = !isUnavailable && (product.stockStatus === 'low_stock' || activeVariant.stockCount <= 5);

  const badge = isUnavailable
    ? { label: t(UI_TEXT.outOfStock.en, UI_TEXT.outOfStock.ta), classes: 'bg-rose-100 text-rose-800 border-rose-200' }
    : isLowStock
      ? { label: t(UI_TEXT.lowStock.en, UI_TEXT.lowStock.ta), classes: 'bg-amber-100 text-amber-900 border-amber-200' }
      : { label: t(UI_TEXT.inStock.en, UI_TEXT.inStock.ta), classes: 'bg-emerald-100 text-emerald-800 border-emerald-200' };

  const etaText =
    product.stockStatus === 'low_stock' ? product.deliveryDaysLowStock : product.deliveryDaysInStock;

  const showSafety = ['chem-acid', 'chem-bleaching-powder', 'chem-bleaching-water'].includes(product.id);
  const roundedAvg = Math.round(product.averageRating);

  return `
    <article class="flex flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs transition-all hover:border-emerald-300 hover:shadow-md">
      <div class="relative bg-slate-50 p-4">
        <div data-action="open-product" data-id="${esc(product.id)}" class="mx-auto flex h-44 w-full cursor-pointer items-center justify-center">
          <img src="${esc(product.image)}" alt="${esc(product.nameEn)}" class="h-40 w-40 object-contain transition-transform duration-300 hover:scale-105" />
        </div>
        <span class="absolute top-3 left-3 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${badge.classes}">
          ${esc(badge.label)}
        </span>
        <button type="button" data-action="listen-product" data-id="${esc(product.id)}" class="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 shadow-xs transition-colors hover:border-emerald-500 hover:text-emerald-800">
          ${icon('volume2', 'h-3.5 w-3.5 text-emerald-700')}
          <span>${esc(t('Listen', 'கேள்'))}</span>
        </button>
      </div>

      <div class="flex flex-1 flex-col justify-between p-4">
        <div>
          <div class="flex items-center justify-between gap-2 text-[11px] font-semibold text-emerald-700 uppercase">
            <span>${esc(t(product.categoryEn, product.categoryTa))}</span>
            <span class="inline-flex items-center gap-1 text-slate-700">
              ${icon('star', 'h-3.5 w-3.5 fill-amber-400 text-amber-400')}
              ${Number(product.averageRating).toFixed(1)} (${product.ratingCount})
            </span>
          </div>

          <h3 data-action="open-product" data-id="${esc(product.id)}" class="mt-1 cursor-pointer text-base font-bold text-slate-900 hover:text-emerald-800">
            ${esc(t(product.nameEn, product.nameTa))}
          </h3>

          <p class="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-600">
            ${esc(t(product.descriptionEn, product.descriptionTa))}
          </p>

          <div class="mt-3">
            <p class="mb-1.5 text-[11px] font-semibold text-slate-500 uppercase">
              ${esc(t('Select Size / Litre', 'அளவு தேர்வு'))}
            </p>
            <div class="flex flex-wrap gap-1.5">
              ${product.variants
                .map((v) => {
                  const active = v.id === activeVariant.id;
                  const out = v.stockCount <= 0;
                  return `
                    <button type="button" data-action="select-variant" data-product="${esc(product.id)}" data-variant="${esc(v.id)}" class="rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-all ${
                      active
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : out
                          ? 'border-slate-200 bg-slate-100 text-slate-400 line-through'
                          : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-emerald-400'
                    }">
                      ${esc(t(v.labelEn, v.labelTa))}
                    </button>
                  `;
                })
                .join('')}
            </div>
          </div>

          ${
            showSafety
              ? `
            <div class="mt-2.5 flex items-start gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-900">
              ${icon('alertTriangle', 'mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700')}
              <span class="line-clamp-2">${esc(t(product.safetyNoteEn, product.safetyNoteTa))}</span>
            </div>`
              : ''
          }
        </div>

        <div class="mt-4 space-y-3 border-t border-slate-100 pt-3">
          <div class="flex items-end justify-between">
            <div>
              <div class="flex items-baseline gap-2">
                <span class="text-xl font-extrabold text-slate-900">₹${activeVariant.price}</span>
                ${
                  activeVariant.originalPrice && activeVariant.originalPrice > activeVariant.price
                    ? `<span class="text-xs text-slate-400 line-through">₹${activeVariant.originalPrice}</span>`
                    : ''
                }
              </div>
              <p class="mt-0.5 flex items-center gap-1 text-[11px] font-medium text-slate-500">
                ${icon('clock', 'h-3 w-3 text-emerald-700')}
                ${
                  isUnavailable
                    ? esc(t('Restocking soon', 'விரைவில் வரும்'))
                    : `${esc(t('Delivery', 'டெலிவரி'))}: ${esc(etaText)} (${activeVariant.stockCount} left)`
                }
              </p>
            </div>
            <button type="button" data-action="open-product" data-id="${esc(product.id)}" class="text-xs font-semibold text-emerald-700 underline underline-offset-2 hover:text-emerald-900">
              ${esc(t('Specs', 'விவரம்'))}
            </button>
          </div>

          <div class="flex items-center justify-between rounded-lg bg-slate-50 px-2.5 py-1.5">
            <span class="text-[11px] font-medium text-slate-600">${esc(t('Rate product:', 'மதிப்பீடு:'))}</span>
            <div class="flex items-center gap-0.5">
              ${[1, 2, 3, 4, 5]
                .map(
                  (star) => `
                  <button type="button" data-action="rate-product" data-id="${esc(product.id)}" data-star="${star}" aria-label="Rate ${star} stars" class="p-0.5 transition-transform hover:scale-110">
                    ${icon('star', `h-3.5 w-3.5 ${roundedAvg >= star ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`)}
                  </button>
                `,
                )
                .join('')}
            </div>
          </div>

          <button type="button" data-action="add-to-cart" data-id="${esc(product.id)}" ${isUnavailable ? 'disabled' : ''} class="flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-bold transition-all ${
            isUnavailable
              ? 'cursor-not-allowed bg-slate-200 text-slate-500'
              : 'bg-slate-900 text-white hover:bg-emerald-700 active:scale-[0.98]'
          }">
            ${isUnavailable ? icon('shoppingBag', 'h-4 w-4') : icon('plus', 'h-4 w-4')}
            <span>${esc(isUnavailable ? t(UI_TEXT.outOfStock.en, UI_TEXT.outOfStock.ta) : t(UI_TEXT.addToCart.en, UI_TEXT.addToCart.ta))}</span>
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderCatalogInner() {
  const categories = getCategories();
  const filtered = getFilteredProducts();

  return `
    <div class="mb-6 flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-2 overflow-x-auto pb-1">
        <button type="button" data-action="select-category" data-cat="All" class="shrink-0 rounded-full px-4 py-2 text-xs font-bold transition-all ${state.selectedCategory === 'All' ? 'bg-emerald-700 text-white shadow-xs' : 'border border-slate-200 bg-white text-slate-700 hover:border-emerald-400'}">
          ${esc(t(UI_TEXT.allCategories.en, UI_TEXT.allCategories.ta))}
        </button>
        ${categories
          .map(
            (cat) => `
          <button type="button" data-action="select-category" data-cat="${esc(cat.en)}" class="shrink-0 rounded-full px-4 py-2 text-xs font-bold transition-all ${state.selectedCategory === cat.en ? 'bg-emerald-700 text-white shadow-xs' : 'border border-slate-200 bg-white text-slate-700 hover:border-emerald-400'}">
            ${esc(t(cat.en, cat.ta))}
          </button>
        `,
          )
          .join('')}
      </div>
      <label class="inline-flex cursor-pointer items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700">
        <input id="only-in-stock-chk" type="checkbox" ${state.onlyInStock ? 'checked' : ''} class="h-3.5 w-3.5 rounded accent-emerald-700" />
        ${esc(t('In Stock Only', 'கையிருப்பு மட்டும்'))}
      </label>
    </div>

    ${
      filtered.length === 0
        ? `
      <div class="rounded-3xl border border-dashed border-slate-300 bg-white p-12 text-center">
        <p class="text-base font-bold text-slate-800">${esc(t('No matching products found.', 'பொருட்கள் எதுவும் இல்லை.'))}</p>
        <button type="button" data-action="reset-filters" class="mt-4 rounded-xl bg-emerald-700 px-5 py-2 text-xs font-bold text-white">
          ${esc(t('Show All Products', 'அனைத்தையும் காட்டு'))}
        </button>
      </div>`
        : `
      <div class="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        ${filtered.map(renderProductCard).join('')}
      </div>`
    }
  `;
}

function renderStorefront() {
  const brandTitle = state.settings
    ? t(state.settings.brandNameEn, state.settings.brandNameTa)
    : 'Attur Home Care Chemicals';
  const cartCount = state.cart.reduce((s, i) => s + i.quantity, 0);
  const cartTotal = state.cart.reduce((s, i) => s + i.variant.price * i.quantity, 0);

  const cleanPhone = (state.settings?.whatsappNumber || '').replace(/[^\d]/g, '');
  const mapsUrl = state.settings
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(state.settings.mapQuery)}`
    : '#';

  const safetyTips = [
    {
      en: 'NEVER mix Acid with Bleaching Powder or Bleaching Water (causes toxic fumes).',
      ta: 'ஆசிட் உடன் பிளீச்சிங் பவுடர் அல்லது பிளீச்சிங் வாட்டரை ஒருபோதும் கலக்காதீர்கள்.',
    },
    {
      en: 'Always wear rubber gloves and slippers while using Bathroom/Tile Acid.',
      ta: 'ஆசிட் பயன்படுத்தும்போது கையுறை மற்றும் செருப்பு அணிந்து பயன்படுத்தவும்.',
    },
    {
      en: 'Keep all chemical bottles tightly capped and away from children.',
      ta: 'அனைத்து கெமிக்கல் பாட்டில்களையும் மூடி குழந்தைகள் கைக்கு எட்டாமல் வைக்கவும்.',
    },
    {
      en: 'Wash hands and utensils thoroughly with clean water after cleaning.',
      ta: 'சுத்தம் செய்த பின் கைகளையும் பாத்திரங்களையும் சுத்தமான தண்ணீரில் கழுவவும்.',
    },
  ];

  return `
    <div class="flex min-h-screen flex-col bg-slate-50 pb-20 text-slate-900 sm:pb-0">
      <header class="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur-md">
        <div class="bg-emerald-800 px-3 py-1.5 text-center text-xs font-medium text-emerald-50">
          <span class="inline-flex items-center gap-1.5">
            ${icon('mapPin', 'h-3.5 w-3.5 shrink-0 text-emerald-200')}
            ${esc(t(UI_TEXT.homeSupplyBadge.en, UI_TEXT.homeSupplyBadge.ta))} · Attur Bus Stand &amp; Rasipuram Kootroad Delivery
          </span>
        </div>

        <div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div class="flex items-center gap-3">
            <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-700 text-lg font-extrabold text-white shadow-xs">AH</div>
            <div>
              <h1 class="text-base font-bold leading-tight text-slate-900 sm:text-lg">${esc(brandTitle)}</h1>
              <p class="text-[11px] font-medium text-emerald-700">${esc(t('Direct from Home · Attur', 'வீட்டிலிருந்தே நேரடி விற்பனை · ஆத்தூர்'))}</p>
            </div>
          </div>

          <div class="order-3 flex w-full items-center gap-2 lg:order-2 lg:w-auto lg:flex-1 lg:max-w-md lg:px-4">
            <div class="relative flex-1">
              <span class="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400">${icon('search', 'h-4 w-4')}</span>
              <input id="catalog-search" type="text" value="${esc(state.search)}" placeholder="${esc(t(UI_TEXT.searchPlaceholder.en, UI_TEXT.searchPlaceholder.ta))}" class="w-full rounded-full border border-slate-300 bg-slate-50 py-2 pr-8 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-emerald-600 focus:bg-white focus:outline-none" />
              ${
                state.search
                  ? `<button type="button" data-action="clear-search" aria-label="Clear search" class="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-700">${icon('x', 'h-3.5 w-3.5')}</button>`
                  : ''
              }
            </div>
            <button type="button" data-action="toggle-voice" class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold transition-all ${state.isListening ? 'voice-pulse bg-emerald-600 text-white' : 'border border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'}">
              ${state.isListening ? icon('micOff', 'h-4 w-4') : icon('mic', 'h-4 w-4')}
              <span class="hidden sm:inline">${esc(state.isListening ? t('Stop', 'நிறுத்து') : t('Voice', 'குரல்'))}</span>
            </button>
          </div>

          <div class="order-2 flex items-center gap-2 lg:order-3">
            ${renderLanguageToggle()}
            <button type="button" data-action="open-assistant" class="inline-flex items-center gap-1.5 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-800 transition-colors hover:bg-indigo-100">
              ${icon('bot', 'h-4 w-4')}
              <span class="hidden md:inline">AI</span>
            </button>
            <button type="button" data-action="open-my-orders" class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100">
              ${icon('packageCheck', 'h-4 w-4 text-emerald-700')}
              <span class="hidden md:inline">${esc(t('My Orders', 'ஆர்டர்கள்'))}</span>
            </button>
            <div class="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 py-1 pr-1.5 pl-3 text-xs font-bold text-emerald-900">
              ${icon('user', 'h-3.5 w-3.5 text-emerald-700')}
              <span class="max-w-[90px] truncate">${esc(state.currentUser.name)}</span>
              <button type="button" data-action="logout" title="${esc(t('Logout', 'வெளியேறு'))}" aria-label="Logout" class="rounded-full p-1 text-emerald-700 hover:bg-emerald-200/70 hover:text-rose-700">
                ${icon('logOut', 'h-3.5 w-3.5')}
              </button>
            </div>
            <button type="button" data-action="open-admin" class="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-100">
              ${icon('settings', 'h-4 w-4')}
              <span class="hidden md:inline">${esc(t('Owner', 'உரிமையாளர்'))}</span>
            </button>
            <button type="button" data-action="open-cart" class="relative inline-flex items-center gap-1.5 rounded-full bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white shadow-xs transition-all hover:bg-emerald-800">
              ${icon('shoppingBag', 'h-4 w-4')}
              <span class="hidden sm:inline">${esc(t('Order', 'ஆர்டர்'))}</span>
              <span class="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-amber-400 px-1.5 text-[11px] font-bold text-slate-950">${cartCount}</span>
            </button>
          </div>
        </div>
      </header>

      ${
        state.recentOrderBanner
          ? `
        <div class="border-b border-emerald-200 bg-emerald-50 px-4 py-3">
          <div class="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 text-xs font-bold text-emerald-900">
            <span class="inline-flex items-center gap-2">
              ${icon('checkCircle2', 'h-4 w-4 text-emerald-700')}
              ${esc(t(UI_TEXT.orderPlacedSuccess.en, UI_TEXT.orderPlacedSuccess.ta))} (${esc(state.recentOrderBanner.orderCode)}) — ${esc(t(state.recentOrderBanner.estimatedDeliveryEn, state.recentOrderBanner.estimatedDeliveryTa))}
            </span>
            <a href="${esc(state.recentOrderBanner.whatsappUrl)}" target="_blank" rel="noreferrer" class="inline-flex items-center gap-1 rounded-full bg-green-600 px-3 py-1 text-white hover:bg-green-700">
              ${icon('messageCircle', 'h-3.5 w-3.5')}
              WhatsApp
            </a>
          </div>
        </div>`
          : ''
      }

      ${
        state.voiceFeedback
          ? `<div class="border-b border-indigo-200 bg-indigo-50 px-4 py-2.5 text-center text-xs font-semibold text-indigo-900">${esc(state.voiceFeedback)}</div>`
          : ''
      }

      <section class="border-b border-slate-200 bg-gradient-to-br from-emerald-50 via-white to-sky-50">
        <div class="mx-auto grid max-w-7xl items-center gap-8 px-4 py-8 sm:px-6 md:grid-cols-12 md:py-12 lg:px-8">
          <div class="md:col-span-7">
            <div class="flex flex-wrap items-center gap-2">
              <span class="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-white px-3 py-1 text-xs font-bold text-emerald-800 shadow-xs">
                ${icon('home', 'h-3.5 w-3.5')}
                ${esc(t(UI_TEXT.homeSupplyBadge.en, UI_TEXT.homeSupplyBadge.ta))}
              </span>
              <span class="inline-flex items-center rounded-full bg-emerald-700 px-3 py-1 text-xs font-bold text-white">
                ${esc(t(`Welcome, ${state.currentUser.name}!`, `வணக்கம், ${state.currentUser.name}!`))}
              </span>
            </div>
            <h2 class="mt-3 text-3xl leading-tight font-extrabold tracking-tight text-slate-900 sm:text-4xl">
              ${esc(t(UI_TEXT.heroTitle.en, UI_TEXT.heroTitle.ta))}
            </h2>
            <p class="mt-3 max-w-2xl text-sm leading-relaxed text-slate-600">
              ${esc(t(UI_TEXT.heroSubtitle.en, UI_TEXT.heroSubtitle.ta))}
            </p>
            <div class="mt-6 flex flex-wrap gap-3">
              <button type="button" data-action="toggle-voice" class="inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-bold shadow-xs transition-all ${state.isListening ? 'voice-pulse bg-emerald-600 text-white' : 'bg-emerald-700 text-white hover:bg-emerald-800'}">
                ${state.isListening ? icon('micOff', 'h-5 w-5') : icon('mic', 'h-5 w-5')}
                ${esc(t(UI_TEXT.voiceButton.en, UI_TEXT.voiceButton.ta))}
              </button>
              <button type="button" data-action="open-assistant" class="inline-flex items-center gap-2 rounded-2xl border border-indigo-200 bg-white px-5 py-3 text-sm font-bold text-indigo-800 shadow-xs hover:bg-indigo-50">
                ${icon('bot', 'h-5 w-5')}
                ${esc(t(UI_TEXT.aiAssistantTitle.en, UI_TEXT.aiAssistantTitle.ta))}
              </button>
              <button type="button" data-action="listen-hero" class="inline-flex items-center gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-100">
                ${icon('volume2', 'h-5 w-5 text-emerald-700')}
                ${esc(t('Listen', 'கேட்கவும்'))}
              </button>
            </div>
          </div>

          <div class="md:col-span-5">
            <div class="rounded-3xl border border-emerald-200 bg-white p-5 shadow-sm">
              <div class="flex items-center gap-2 text-xs font-extrabold text-emerald-800 uppercase">
                ${icon('sparkles', 'h-4 w-4')}
                ${esc(t('How Ordering Works', 'ஆர்டர் செய்யும் முறை'))}
              </div>
              <ol class="mt-3 space-y-2.5 text-xs text-slate-700">
                <li class="flex gap-2.5">
                  <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-800">1</span>
                  <span>${esc(t('Choose product & pack size (1 Litre, 0.5 kg) — or speak into Voice Search!', 'பொருள் மற்றும் அளவை (1 லிட்டர், 0.5 கிலோ) தேர்ந்தெடுக்கவும் — அல்லது குரலில் சொல்லுங்கள்!'))}</span>
                </li>
                <li class="flex gap-2.5">
                  <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-800">2</span>
                  <span>${esc(t('Select Home Pickup (no retail shop) or Attur Bus Stand / Rasipuram Kootroad delivery.', 'வீட்டில் நேரில் வாங்குதல் அல்லது ஆத்தூர் பேருந்து நிலையம் / ராசிபுரம் கூட்ரோடு டெலிவரியைத் தேர்ந்தெடுக்கவும்.'))}</span>
                </li>
                <li class="flex gap-2.5">
                  <span class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 font-bold text-emerald-800">3</span>
                  <span>${esc(t('Order goes directly to Owner WhatsApp & you get instant stock-based delivery date!', 'ஆர்டர் நேரடியாக உரிமையாளர் வாட்ஸ்அப்பிற்கு செல்லும் & டெலிவரி நாட்கள் உடனே அறிவிக்கப்படும்!'))}</span>
                </li>
              </ol>
            </div>
          </div>
        </div>
      </section>

      <main class="flex-1">
        <section id="catalog-section" class="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
          ${renderCatalogInner()}
        </section>

        <section class="mx-auto max-w-7xl px-4 pb-4 sm:px-6 lg:px-8">
          <div class="rounded-3xl border border-amber-200 bg-amber-50/80 p-6">
            <div class="flex items-center gap-2 text-amber-900">
              ${icon('shieldAlert', 'h-5 w-5 text-amber-700')}
              <h2 class="text-base font-extrabold">${esc(t('Important Home Chemical Safety Rules', 'வீட்டு கெமிக்கல் பாதுகாப்பு விதிகள்'))}</h2>
            </div>
            <div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              ${safetyTips
                .map(
                  (tip) => `
                <div class="flex items-start gap-2 rounded-2xl border border-amber-200/80 bg-white p-3.5 text-xs font-medium text-slate-800">
                  ${icon('alertTriangle', 'mt-0.5 h-4 w-4 shrink-0 text-amber-600')}
                  <span>${esc(t(tip.en, tip.ta))}</span>
                </div>`,
                )
                .join('')}
            </div>
          </div>
        </section>

        ${
          state.settings
            ? `
          <section id="delivery-section" class="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
            <div class="grid gap-6 lg:grid-cols-12">
              <div class="rounded-3xl border border-emerald-200 bg-gradient-to-br from-emerald-900 to-teal-900 p-6 text-white shadow-sm lg:col-span-6 sm:p-8">
                <div class="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-emerald-100">
                  ${icon('home', 'h-3.5 w-3.5')}
                  ${esc(t('No Commercial Shop — Direct From Home', 'தனி கடை இல்லை — வீட்டிலிருந்தே நேரடி விற்பனை'))}
                </div>
                <h2 class="mt-4 text-2xl font-extrabold">${esc(t('Buy Directly at Our Home Location', 'எங்கள் வீட்டு முகவரியில் நேரில் வாங்குங்கள்'))}</h2>
                <p class="mt-2 text-sm leading-relaxed text-emerald-100">${esc(t(state.settings.noShopNoticeEn, state.settings.noShopNoticeTa))}</p>
                <div class="mt-5 rounded-2xl border border-white/15 bg-white/10 p-4">
                  <p class="flex items-start gap-2 text-sm font-semibold text-white">
                    ${icon('mapPin', 'mt-0.5 h-4 w-4 shrink-0 text-amber-300')}
                    <span>${esc(t(state.settings.pickupAddressEn, state.settings.pickupAddressTa))}</span>
                  </p>
                </div>
                <div class="mt-5 flex flex-wrap gap-3">
                  <a href="${esc(mapsUrl)}" target="_blank" rel="noreferrer" class="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-emerald-950 transition-colors hover:bg-emerald-50">
                    ${icon('navigation', 'h-4 w-4')}
                    ${esc(t('Open Home Location in Maps', 'வரைபடத்தில் வீட்டு முகவரி'))}
                  </a>
                  <a href="https://wa.me/${esc(cleanPhone)}" target="_blank" rel="noreferrer" class="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-emerald-700/60 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-emerald-700">
                    ${icon('messageCircle', 'h-4 w-4')}
                    ${esc(t('Chat on WhatsApp', 'வாட்ஸ்அப்பில் பேசவும்'))}
                  </a>
                  <a href="tel:+${esc(cleanPhone)}" class="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-white/10 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-white/20">
                    ${icon('phoneCall', 'h-4 w-4')}
                    ${esc(t('Call Owner', 'அழைக்கவும்'))}
                  </a>
                </div>
              </div>

              <div class="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs lg:col-span-6 sm:p-8">
                <div class="flex items-center gap-2 text-emerald-700">
                  ${icon('truck', 'h-5 w-5')}
                  <h2 class="text-xl font-extrabold text-slate-900">${esc(t(UI_TEXT.deliveryAreasTitle.en, UI_TEXT.deliveryAreasTitle.ta))}</h2>
                </div>
                <p class="mt-1.5 text-xs text-slate-600">${esc(t('Delivery time is automatically decided based on live product stock availability.', 'பொருட்களின் கையிருப்பைப் பொறுத்து டெலிவரி நாட்கள் தானாக கணக்கிடப்படும்.'))}</p>
                <div class="mt-5 space-y-3">
                  ${state.settings.deliveryZones
                    .map(
                      (z) => `
                    <div class="flex flex-col justify-between gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3.5 sm:flex-row sm:items-center">
                      <div>
                        <p class="text-sm font-bold text-slate-900">${esc(t(z.nameEn, z.nameTa))}</p>
                        <p class="mt-0.5 text-xs text-slate-600">${esc(t(z.etaInStockEn, z.etaInStockTa))}</p>
                      </div>
                      <span class="w-fit shrink-0 rounded-full px-3 py-1 text-xs font-bold ${z.fee === 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-800'}">
                        ${z.fee === 0 ? esc(t('FREE', 'இலவசம்')) : `₹${z.fee} ${esc(t('Delivery', 'டெலிவரி'))}`}
                      </span>
                    </div>`,
                    )
                    .join('')}
                </div>
              </div>
            </div>
          </section>`
            : ''
        }

        <section id="feedback-section" class="mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8">
          <div class="rounded-3xl border border-slate-200 bg-white p-6 shadow-xs sm:p-8">
            <span class="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-700">
              ${icon('lock', 'h-3.5 w-3.5 text-emerald-700')}
              ${esc(t('Private Owner Inbox', 'உரிமையாளருக்கு மட்டும்'))}
            </span>
            <h2 class="mt-2 text-2xl font-extrabold text-slate-900">${esc(t(UI_TEXT.feedbackTitle.en, UI_TEXT.feedbackTitle.ta))}</h2>
            <p class="mt-1.5 text-xs leading-relaxed text-slate-600">${esc(t(UI_TEXT.feedbackNote.en, UI_TEXT.feedbackNote.ta))}</p>

            <form id="feedback-form" class="mt-5 space-y-4">
              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label class="mb-1 block text-xs font-semibold text-slate-700">${esc(t('Your Name *', 'உங்கள் பெயர் *'))}</label>
                  <input id="fb-name" type="text" required value="${esc(state.feedbackForm.customerName)}" placeholder="${esc(t('e.g. Rajesh', 'எ.கா. ராஜேஷ்'))}" class="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none" />
                </div>
                <div>
                  <label class="mb-1 block text-xs font-semibold text-slate-700">${esc(t('Phone / WhatsApp (Optional)', 'தொலைபேசி எண் (விருப்பம்)'))}</label>
                  <input id="fb-phone" type="tel" value="${esc(state.feedbackForm.phone)}" placeholder="98765 43210" class="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none" />
                </div>
              </div>

              <div class="grid gap-4 sm:grid-cols-2">
                <div>
                  <label class="mb-1 block text-xs font-semibold text-slate-700">${esc(t('Product (Optional)', 'பொருள் (விருப்பம்)'))}</label>
                  <select id="fb-product" class="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none">
                    <option value="">${esc(t('General Store Feedback', 'பொதுவான கருத்து'))}</option>
                    ${state.products
                      .map(
                        (p) => `<option value="${esc(p.id)}" ${state.feedbackForm.productId === p.id ? 'selected' : ''}>${esc(t(p.nameEn, p.nameTa))}</option>`,
                      )
                      .join('')}
                  </select>
                </div>
                <div>
                  <label class="mb-1 block text-xs font-semibold text-slate-700">${esc(t('Public Star Rating', 'பொது நட்சத்திர மதிப்பீடு'))}</label>
                  <div class="flex h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 bg-slate-50 px-3">
                    ${[1, 2, 3, 4, 5]
                      .map(
                        (s) => `
                      <button type="button" data-action="set-fb-rating" data-rating="${s}" class="p-0.5 transition-transform hover:scale-110">
                        ${icon('star', `h-5 w-5 ${s <= state.feedbackForm.rating ? 'fill-amber-400 text-amber-400' : 'text-slate-300'}`)}
                      </button>`,
                      )
                      .join('')}
                    <span class="ml-2 text-xs font-semibold text-slate-600">${state.feedbackForm.rating} / 5</span>
                  </div>
                </div>
              </div>

              <div>
                <label class="mb-1 block text-xs font-semibold text-slate-700">${esc(t('Your Private Message to Owner *', 'உரிமையாளருக்கான தனிப்பட்ட செய்தி *'))}</label>
                <textarea id="fb-message" required rows="3" placeholder="${esc(t('Share product quality feedback, suggestion, or delivery request (only owner sees this)...', 'பொருளின் தரம் அல்லது டெலிவரி பற்றிய கருத்தை இங்கே எழுதவும் (உரிமையாளர் மட்டுமே பார்ப்பார்)...'))}" class="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm focus:border-emerald-600 focus:bg-white focus:outline-none">${esc(state.feedbackForm.message)}</textarea>
              </div>

              ${state.feedbackSuccess ? `<div class="flex items-center gap-2 rounded-xl bg-emerald-50 p-3 text-xs font-semibold text-emerald-800">${icon('checkCircle2', 'h-4 w-4 shrink-0')} ${esc(state.feedbackSuccess)}</div>` : ''}
              ${state.feedbackError ? `<div class="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-800">${esc(state.feedbackError)}</div>` : ''}

              <button type="submit" ${state.feedbackSubmitting ? 'disabled' : ''} class="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-6 py-3 text-sm font-bold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50">
                ${icon('send', 'h-4 w-4')}
                ${esc(state.feedbackSubmitting ? t('Sending...', 'அனுப்புகிறது...') : t('Send Private Feedback', 'தனிப்பட்ட கருத்தை அனுப்பவும்'))}
              </button>
            </form>
          </div>
        </section>
      </main>

      <footer class="border-t border-slate-200 bg-slate-900 px-4 py-8 text-center text-xs text-slate-400">
        <p class="font-bold text-white">${esc(brandTitle)}</p>
        <p class="mt-1">${esc(t('Home-based chemical supply (No Retail Shop) · Attur Bus Stand · Rasipuram Kootroad · Attur', 'வீட்டிலிருந்தே நேரடி கெமிக்கல் விற்பனை (கடை இல்லை) · ஆத்தூர் பேருந்து நிலையம் · ராசிபுரம் கூட்ரோடு'))}</p>
      </footer>

      ${
        cartCount > 0
          ? `
        <div class="fixed inset-x-0 bottom-0 z-30 border-t border-emerald-200 bg-white px-4 py-3 shadow-lg sm:hidden">
          <button type="button" data-action="open-cart" class="flex w-full items-center justify-between rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white">
            <span class="inline-flex items-center gap-2">
              ${icon('shoppingBag', 'h-4 w-4')}
              ${cartCount} ${esc(t('items', 'பொருட்கள்'))} · ₹${cartTotal}
            </span>
            <span>${esc(t('Order on WhatsApp →', 'வாட்ஸ்அப் ஆர்டர் →'))}</span>
          </button>
        </div>`
          : ''
      }
    </div>
  `;
}

function renderProductDetailModal() {
  if (!state.activeProductId) return '';
  const product = state.products.find((p) => p.id === state.activeProductId);
  if (!product) return '';
  const activeVariant =
    product.variants.find((v) => v.id === state.activeModalVariantId) || product.variants[0];
  if (!activeVariant) return '';

  const isUnavailable = product.stockStatus === 'out_of_stock' || activeVariant.stockCount <= 0;
  const deliveryEta =
    product.stockStatus === 'low_stock' ? product.deliveryDaysLowStock : product.deliveryDaysInStock;

  return `
    <div data-action="close-product-modal" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs">
      <div data-stop="true" role="dialog" aria-modal="true" class="relative grid max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-3xl bg-white shadow-2xl md:grid-cols-12">
        <button type="button" data-action="close-product-modal" aria-label="Close" class="absolute top-4 right-4 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200">
          ${icon('x', 'h-4 w-4')}
        </button>

        <div class="flex flex-col items-center justify-center bg-slate-50 p-8 md:col-span-5">
          <img src="${esc(product.image)}" alt="${esc(product.nameEn)}" class="h-56 w-56 object-contain" />
          <button type="button" data-action="listen-modal-product" class="mt-4 inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-white px-4 py-2 text-xs font-semibold text-emerald-800 shadow-xs hover:bg-emerald-50">
            ${icon('volume2', 'h-4 w-4')}
            ${esc(t('Listen Product Details', 'பொருள் விவரத்தைக் கேட்கவும்'))}
          </button>
        </div>

        <div class="flex flex-col justify-between p-6 md:col-span-7">
          <div>
            <div class="flex items-center gap-3 text-xs font-semibold text-emerald-700 uppercase">
              <span>${esc(t(product.categoryEn, product.categoryTa))}</span>
              <span class="inline-flex items-center gap-1 text-slate-700">
                ${icon('star', 'h-3.5 w-3.5 fill-amber-400 text-amber-400')}
                ${Number(product.averageRating).toFixed(1)} (${product.ratingCount})
              </span>
            </div>
            <h2 class="mt-1.5 text-2xl font-extrabold text-slate-900">${esc(t(product.nameEn, product.nameTa))}</h2>
            <p class="mt-2 text-sm leading-relaxed text-slate-600">${esc(t(product.descriptionEn, product.descriptionTa))}</p>

            <div class="mt-5">
              <p class="mb-2 flex items-center gap-1.5 text-xs font-bold tracking-wider text-slate-700 uppercase">
                ${icon('package', 'h-4 w-4 text-emerald-700')}
                ${esc(t(UI_TEXT.specifications.en, UI_TEXT.specifications.ta))}
              </p>
              <div class="grid grid-cols-1 gap-2 sm:grid-cols-3">
                ${product.variants
                  .map((v) => {
                    const selected = v.id === activeVariant.id;
                    return `
                    <button type="button" data-action="select-modal-variant" data-variant="${esc(v.id)}" class="rounded-xl border p-2.5 text-left transition-all ${selected ? 'border-emerald-700 bg-emerald-50 ring-2 ring-emerald-600/20' : 'border-slate-200 bg-white hover:border-emerald-400'}">
                      <p class="text-xs font-bold text-slate-900">${esc(t(v.labelEn, v.labelTa))}</p>
                      <p class="mt-0.5 text-sm font-extrabold text-emerald-800">₹${v.price}</p>
                      <p class="text-[11px] text-slate-500">${v.stockCount > 0 ? `${v.stockCount} ${esc(t('in stock', 'உள்ளது'))}` : esc(t('Out of stock', 'இல்லை'))}</p>
                    </button>`;
                  })
                  .join('')}
              </div>
            </div>

            <div class="mt-4 space-y-2.5">
              <div class="rounded-xl bg-slate-50 p-3">
                <p class="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  ${icon('droplets', 'h-3.5 w-3.5 text-sky-600')}
                  ${esc(t(UI_TEXT.usageGuide.en, UI_TEXT.usageGuide.ta))}
                </p>
                <p class="mt-1 text-xs leading-relaxed text-slate-600">${esc(t(product.usageEn, product.usageTa))}</p>
              </div>
              <div class="rounded-xl bg-amber-50 p-3">
                <p class="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                  ${icon('alertTriangle', 'h-3.5 w-3.5 text-amber-700')}
                  ${esc(t(UI_TEXT.safetyWarning.en, UI_TEXT.safetyWarning.ta))}
                </p>
                <p class="mt-1 text-xs leading-relaxed text-amber-900">${esc(t(product.safetyNoteEn, product.safetyNoteTa))}</p>
              </div>
            </div>
          </div>

          <div class="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p class="text-2xl font-extrabold text-slate-900">₹${activeVariant.price}</p>
              <p class="flex items-center gap-1 text-xs text-slate-500">
                ${icon('clock', 'h-3.5 w-3.5 text-emerald-700')}
                ${isUnavailable ? esc(t('Currently unavailable', 'தற்போது கையிருப்பு இல்லை')) : `${esc(t('Est. Delivery', 'டெலிவரி'))}: ${esc(deliveryEta)}`}
              </p>
            </div>
            <button type="button" data-action="modal-add-to-cart" ${isUnavailable ? 'disabled' : ''} class="inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-bold transition-all ${isUnavailable ? 'cursor-not-allowed bg-slate-200 text-slate-500' : 'bg-emerald-700 text-white hover:bg-emerald-800'}">
              ${icon('shoppingBag', 'h-4 w-4')}
              ${esc(t(UI_TEXT.addToCart.en, UI_TEXT.addToCart.ta))}
            </button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderCartDrawer() {
  if (!state.isCartOpen) return '';
  const zones = state.settings?.deliveryZones || [];
  const activeZone = zones.find((z) => z.id === state.cartForm.deliveryZoneId) || zones[0];
  const subtotal = state.cart.reduce((s, i) => s + i.variant.price * i.quantity, 0);
  const deliveryFee = state.cart.length === 0 ? 0 : activeZone?.fee ?? 0;
  const totalAmount = subtotal + deliveryFee;
  const needsBatchPrep = state.cart.some(
    (i) => i.product.stockStatus === 'low_stock' || i.quantity > i.variant.stockCount,
  );
  const liveEtaText = activeZone
    ? needsBatchPrep
      ? t(activeZone.etaLowStockEn, activeZone.etaLowStockTa)
      : t(activeZone.etaInStockEn, activeZone.etaInStockTa)
    : '1–2 days';

  let bodyHtml = '';
  if (state.cartConfirmation) {
    const c = state.cartConfirmation;
    bodyHtml = `
      <div class="flex flex-1 flex-col justify-between overflow-y-auto p-6">
        <div class="rounded-3xl border border-emerald-200 bg-white p-6 text-center shadow-xs">
          <div class="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
            ${icon('checkCircle2', 'h-9 w-9')}
          </div>
          <div class="mt-4 inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-800">
            ${icon('bell', 'h-3.5 w-3.5')}
            ${esc(t('Customer Notification', 'வாடிக்கையாளர் அறிவிப்பு'))}
          </div>
          <h3 class="mt-3 text-xl font-extrabold text-slate-900">${esc(t(UI_TEXT.orderPlacedSuccess.en, UI_TEXT.orderPlacedSuccess.ta))}</h3>
          <p class="mt-1 text-xs font-semibold text-slate-500">Order ID: <span class="text-slate-900">${esc(c.orderCode)}</span></p>
          <div class="mt-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-left">
            <p class="flex items-center gap-1.5 text-xs font-bold text-emerald-900">
              ${icon('clock', 'h-4 w-4')}
              ${esc(t('Estimated Delivery / Pickup (Based on Stock Availability):', 'கையிருப்பின் அடிப்படையில் டெலிவரி / நேரில் பெறும் நேரம்:'))}
            </p>
            <p class="mt-1 text-sm font-extrabold text-emerald-800">
              ${esc(t(`You will receive your order: ${c.estimatedDeliveryEn}`, `உங்கள் ஆர்டர் கிடைக்கும் நேரம்: ${c.estimatedDeliveryTa}`))}
            </p>
          </div>
          <button type="button" data-action="listen-order-confirmation" class="mt-4 inline-flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100">
            ${icon('volume2', 'h-4 w-4 text-emerald-700')}
            ${esc(t('Listen Confirmation', 'அறிவிப்பைக் கேட்கவும்'))}
          </button>
          <div class="mt-5 space-y-2.5 border-t border-slate-100 pt-5">
            <p class="text-xs text-slate-600">${esc(t('Tap below if WhatsApp did not open automatically to send your order to the owner:', 'உரிமையாளரின் வாட்ஸ்அப் தானாகத் திறக்கவில்லை என்றால் கீழே கிளிக் செய்யவும்:'))}</p>
            <a href="${esc(c.whatsappUrl)}" target="_blank" rel="noreferrer" class="flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 py-3.5 text-sm font-bold text-white shadow-xs transition-colors hover:bg-green-700">
              ${icon('messageCircle', 'h-5 w-5')}
              ${esc(t('Send Order on WhatsApp', 'வாட்ஸ்அப்பில் ஆர்டர் அனுப்பவும்'))}
              ${icon('externalLink', 'h-4 w-4')}
            </a>
          </div>
        </div>
        <button type="button" data-action="close-cart" class="mt-4 w-full rounded-xl border border-slate-300 bg-white py-3 text-xs font-bold text-slate-800 hover:bg-slate-100">
          ${esc(t('Back to Store', 'கடைக்குத் திரும்பவும்'))}
        </button>
      </div>
    `;
  } else if (state.cart.length === 0) {
    bodyHtml = `
      <div class="flex flex-1 flex-col items-center justify-center px-8 text-center">
        ${icon('shoppingBag', 'h-12 w-12 text-slate-300')}
        <h3 class="mt-3 text-lg font-bold text-slate-900">${esc(t('Your order bag is empty', 'உங்கள் ஆர்டர் பை காலியாக உள்ளது'))}</h3>
        <p class="mt-1 text-xs text-slate-500">${esc(t('Add Phenoil, Soap Oil, Acid, Bleaching Powder, or Bleaching Water.', 'பினாயில், சோப் ஆயில், ஆசிட், பிளீச்சிங் பவுடர் அல்லது பிளீச்சிங் வாட்டர் சேர்க்கவும்.'))}</p>
      </div>
    `;
  } else {
    bodyHtml = `
      <form id="cart-checkout-form" class="flex flex-1 flex-col overflow-hidden">
        <div class="flex-1 space-y-4 overflow-y-auto p-5">
          <div class="space-y-2.5">
            ${state.cart
              .map(
                (item) => `
              <div class="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3">
                <img src="${esc(item.product.image)}" alt="${esc(item.product.nameEn)}" class="h-14 w-14 shrink-0 rounded-xl bg-slate-50 object-contain p-1" />
                <div class="flex-1">
                  <p class="text-xs font-bold text-slate-900">${esc(t(item.product.nameEn, item.product.nameTa))}</p>
                  <p class="text-[11px] font-medium text-emerald-700">${esc(t(item.variant.labelEn, item.variant.labelTa))} · ₹${item.variant.price}</p>
                  <div class="mt-1.5 flex items-center gap-2">
                    <div class="inline-flex items-center rounded-lg border border-slate-200 bg-slate-50">
                      <button type="button" data-action="cart-qty" data-delta="-1" data-product="${esc(item.product.id)}" data-variant="${esc(item.variant.id)}" class="p-1 text-slate-600 hover:text-slate-900">${icon('minus', 'h-3.5 w-3.5')}</button>
                      <span class="min-w-[24px] text-center text-xs font-bold">${item.quantity}</span>
                      <button type="button" data-action="cart-qty" data-delta="1" data-product="${esc(item.product.id)}" data-variant="${esc(item.variant.id)}" class="p-1 text-slate-600 hover:text-slate-900">${icon('plus', 'h-3.5 w-3.5')}</button>
                    </div>
                    <span class="ml-auto text-xs font-extrabold text-slate-900">₹${item.variant.price * item.quantity}</span>
                  </div>
                </div>
                <button type="button" data-action="cart-remove" data-product="${esc(item.product.id)}" data-variant="${esc(item.variant.id)}" class="p-1 text-slate-400 hover:text-rose-600" aria-label="Remove item">
                  ${icon('trash2', 'h-4 w-4')}
                </button>
              </div>`,
              )
              .join('')}
          </div>

          <div class="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <p class="flex items-center gap-1.5 text-xs font-bold text-slate-900">
              ${icon('truck', 'h-4 w-4 text-emerald-700')}
              ${esc(t('Select Pickup or Attur Delivery Area *', 'வீட்டில் பெற / ஆத்தூர் டெலிவரி பகுதியைத் தேர்ந்தெடுக்கவும் *'))}
            </p>
            <select id="cart-zone" class="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2.5 text-xs font-semibold text-slate-900 focus:border-emerald-600 focus:bg-white focus:outline-none">
              ${zones
                .map(
                  (z) => `<option value="${esc(z.id)}" ${activeZone?.id === z.id ? 'selected' : ''}>${esc(t(z.nameEn, z.nameTa))} (${z.fee === 0 ? 'FREE' : `₹${z.fee}`})</option>`,
                )
                .join('')}
            </select>
            <div class="flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
              ${icon('clock', 'h-4 w-4 shrink-0 text-emerald-700')}
              <span>${esc(t('Stock-Based ETA', 'கையிருப்பு டெலிவரி நேரம்'))}: <strong>${esc(liveEtaText)}</strong></span>
            </div>
          </div>

          <div class="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
            <div>
              <label class="mb-1 block text-xs font-semibold text-slate-700">${esc(t('Your Name *', 'உங்கள் பெயர் *'))}</label>
              <input id="cart-name" type="text" required value="${esc(state.cartForm.customerName)}" placeholder="${esc(t('Enter full name', 'முழு பெயர்'))}" class="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs focus:border-emerald-600 focus:bg-white focus:outline-none" />
            </div>
            <div>
              <label class="mb-1 block text-xs font-semibold text-slate-700">${esc(t('Mobile / WhatsApp Number *', 'மொபைல் / வாட்ஸ்அப் எண் *'))}</label>
              <input id="cart-phone" type="tel" required value="${esc(state.cartForm.customerPhone)}" placeholder="98765 43210" class="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs focus:border-emerald-600 focus:bg-white focus:outline-none" />
            </div>
            ${
              activeZone?.id !== 'home-pickup'
                ? `
              <div>
                <label class="mb-1 block text-xs font-semibold text-slate-700">${esc(t('Street / Landmark in Attur *', 'ஆத்தூர் தெரு / அடையாளம் *'))}</label>
                <input id="cart-address" type="text" required value="${esc(state.cartForm.customerAddress)}" placeholder="${esc(t('Door no, street, or near Attur bus stand / Kootroad...', 'கதவு எண், தெரு அல்லது ஆத்தூர் பேருந்து நிலையம் அருகில்...'))}" class="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs focus:border-emerald-600 focus:bg-white focus:outline-none" />
              </div>`
                : ''
            }
            <div>
              <label class="mb-1 block text-xs font-semibold text-slate-700">${esc(t('Notes (Optional)', 'குறிப்பு (விருப்பம்)'))}</label>
              <input id="cart-notes" type="text" value="${esc(state.cartForm.notes)}" placeholder="${esc(t('Preferred delivery time, call before coming...', 'வர வேண்டிய நேரம், வருவதற்கு முன் அழைக்கவும்...'))}" class="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 text-xs focus:border-emerald-600 focus:bg-white focus:outline-none" />
            </div>
          </div>

          ${state.cartError ? `<div class="rounded-xl bg-rose-50 p-3 text-xs font-semibold text-rose-800">${esc(state.cartError)}</div>` : ''}
        </div>

        <div class="border-t border-slate-200 bg-white p-5">
          <div class="space-y-1 text-xs">
            <div class="flex justify-between text-slate-600"><span>${esc(t('Items Subtotal', 'பொருட்கள் தொகை'))}</span><span>₹${subtotal}</span></div>
            <div class="flex justify-between text-slate-600"><span>${esc(t('Delivery Fee', 'டெலிவரி கட்டணம்'))}</span><span>${deliveryFee === 0 ? 'FREE' : `₹${deliveryFee}`}</span></div>
            <div class="flex justify-between border-t border-slate-100 pt-2 text-base font-extrabold text-slate-900"><span>${esc(t('Total Payable', 'மொத்த தொகை'))}</span><span>₹${totalAmount}</span></div>
          </div>
          <button type="submit" ${state.cartSubmitting ? 'disabled' : ''} class="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-green-600 py-3.5 text-xs font-extrabold text-white shadow-xs transition-colors hover:bg-green-700 disabled:opacity-50">
            ${icon('messageCircle', 'h-4 w-4')}
            ${esc(state.cartSubmitting ? t('Placing Order...', 'ஆர்டர் பதிவாகிறது...') : t(UI_TEXT.placeOrderWhatsapp.en, UI_TEXT.placeOrderWhatsapp.ta))}
          </button>
        </div>
      </form>
    `;
  }

  return `
    <div data-action="close-cart" class="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs">
      <aside data-stop="true" role="dialog" aria-modal="true" class="flex h-full w-full max-w-lg flex-col bg-slate-50 shadow-2xl">
        <div class="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4">
          <div class="flex items-center gap-2.5">
            ${icon('shoppingBag', 'h-5 w-5 text-emerald-700')}
            <h2 class="text-base font-extrabold text-slate-900">${esc(t(UI_TEXT.cartTitle.en, UI_TEXT.cartTitle.ta))}</h2>
          </div>
          <button type="button" data-action="close-cart" aria-label="Close" class="rounded-full p-1.5 text-slate-500 hover:bg-slate-100">${icon('x', 'h-5 w-5')}</button>
        </div>
        ${bodyHtml}
      </aside>
    </div>
  `;
}

function renderMyOrdersDrawer() {
  if (!state.isMyOrdersOpen) return '';
  return `
    <div data-action="close-my-orders" class="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs">
      <aside data-stop="true" class="flex h-full w-full max-w-md flex-col bg-slate-50 shadow-2xl">
        <div class="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4">
          <div class="flex items-center gap-2">
            ${icon('packageCheck', 'h-5 w-5 text-emerald-700')}
            <div>
              <h2 class="text-base font-extrabold text-slate-900">${esc(t('My Orders', 'எனது ஆர்டர்கள்'))}</h2>
              ${state.currentUser ? `<p class="text-[11px] text-slate-500">${esc(state.currentUser.name)} · ${esc(state.currentUser.phone)}</p>` : ''}
            </div>
          </div>
          <button type="button" data-action="close-my-orders" aria-label="Close" class="rounded-full p-1.5 text-slate-500 hover:bg-slate-100">${icon('x', 'h-5 w-5')}</button>
        </div>

        <div class="flex-1 space-y-3 overflow-y-auto p-5">
          ${
            state.myOrdersLoading
              ? `<p class="text-center text-xs text-slate-500">${esc(t('Loading your orders...', 'ஆர்டர்கள் ஏற்றப்படுகிறது...'))}</p>`
              : state.myOrders.length === 0
                ? `
              <div class="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center">
                ${icon('packageCheck', 'mx-auto h-10 w-10 text-slate-300')}
                <p class="mt-3 text-sm font-bold text-slate-800">${esc(t('No orders placed yet', 'இதுவரை ஆர்டர் எதுவும் இல்லை'))}</p>
                <p class="mt-1 text-xs text-slate-500">${esc(t('Your placed chemical orders and delivery ETAs will appear here.', 'நீங்கள் செய்யும் ஆர்டர்கள் மற்றும் டெலிவரி விவரங்கள் இங்கே தெரியும்.'))}</p>
              </div>`
                : state.myOrders
                    .map(
                      (ord) => `
                  <div class="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-xs font-extrabold text-slate-900">${esc(ord.orderCode)}</span>
                      <span class="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase ${ord.status === 'delivered' ? 'bg-emerald-100 text-emerald-800' : ord.status === 'confirmed' ? 'bg-sky-100 text-sky-800' : 'bg-amber-100 text-amber-900'}">${esc(ord.status)}</span>
                    </div>
                    <p class="mt-1 text-[11px] text-slate-500">${new Date(ord.createdAt).toLocaleString()} · ${esc(ord.deliveryZoneLabel)}</p>
                    <div class="mt-2.5 space-y-1 border-t border-slate-100 pt-2">
                      ${ord.items
                        .map(
                          (item) => `
                        <div class="flex justify-between text-xs text-slate-700">
                          <span>${esc(t(item.nameEn, item.nameTa))} (${esc(t(item.labelEn, item.labelTa))}) × ${item.quantity}</span>
                          <span class="font-bold">₹${item.lineTotal}</span>
                        </div>`,
                        )
                        .join('')}
                    </div>
                    <div class="mt-2.5 flex items-center justify-between border-t border-slate-100 pt-2">
                      <span class="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-800">
                        ${icon('clock', 'h-3.5 w-3.5')}
                        ${esc(t(ord.estimatedDeliveryEn, ord.estimatedDeliveryTa))}
                      </span>
                      <span class="text-sm font-extrabold text-slate-900">₹${ord.totalAmount}</span>
                    </div>
                    ${
                      ord.whatsappUrl
                        ? `
                      <a href="${esc(ord.whatsappUrl)}" target="_blank" rel="noreferrer" class="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-green-600 py-2 text-xs font-bold text-white hover:bg-green-700">
                        ${icon('messageCircle', 'h-3.5 w-3.5')}
                        ${esc(t('View / Resend on WhatsApp', 'வாட்ஸ்அப்பில் பார்க்க'))}
                        ${icon('externalLink', 'h-3 w-3')}
                      </a>`
                        : ''
                    }
                  </div>`,
                    )
                    .join('')
          }
        </div>
      </aside>
    </div>
  `;
}

function renderAssistantDrawer() {
  if (!state.isAssistantOpen) return '';
  ensureAIWelcome();
  return `
    <div data-action="close-assistant" class="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-xs">
      <aside data-stop="true" class="flex h-full w-full max-w-md flex-col bg-white shadow-2xl">
        <div class="flex items-center justify-between border-b border-slate-200 bg-indigo-900 px-5 py-4 text-white">
          <div class="flex items-center gap-2.5">
            ${icon('bot', 'h-5 w-5 text-indigo-200')}
            <div>
              <h2 class="text-sm font-bold">${esc(t(UI_TEXT.aiAssistantTitle.en, UI_TEXT.aiAssistantTitle.ta))}</h2>
              <p class="text-[11px] text-indigo-200">${esc(t('English & தமிழ் Voice + Text Support', 'தமிழ் & ஆங்கிலம் குரல் உதவி'))}</p>
            </div>
          </div>
          <button type="button" data-action="close-assistant" aria-label="Close AI Assistant" class="rounded-full p-1.5 text-indigo-200 hover:bg-indigo-800 hover:text-white">${icon('x', 'h-5 w-5')}</button>
        </div>

        <div id="ai-messages-box" class="flex-1 space-y-3 overflow-y-auto bg-slate-50 p-4">
          ${state.aiMessages
            .map(
              (msg, idx) => `
            <div class="flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}">
              <div class="max-w-[86%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed shadow-xs ${msg.role === 'user' ? 'bg-emerald-700 text-white' : 'border border-slate-200 bg-white text-slate-800'}">
                <p>${esc(msg.text)}</p>
                ${
                  msg.role === 'assistant'
                    ? `
                  <button type="button" data-action="ai-read-aloud" data-idx="${idx}" class="mt-1.5 inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-700 hover:underline">
                    ${icon('volume2', 'h-3 w-3')}
                    ${esc(t('Read aloud', 'கேட்கவும்'))}
                  </button>`
                    : ''
                }
              </div>
              ${
                msg.recommendedProduct
                  ? `
                <div class="mt-2 flex w-[86%] items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-2.5">
                  <div class="flex items-center gap-2.5">
                    <img src="${esc(msg.recommendedProduct.image)}" alt="${esc(msg.recommendedProduct.nameEn)}" class="h-10 w-10 rounded-lg bg-white object-contain p-1" />
                    <div>
                      <p class="text-xs font-bold text-slate-900">${esc(t(msg.recommendedProduct.nameEn, msg.recommendedProduct.nameTa))}</p>
                      <p class="text-[11px] text-emerald-800">${esc(msg.recommendedProduct.variants[0]?.labelEn || '')} — ₹${msg.recommendedProduct.variants[0]?.price || ''}</p>
                    </div>
                  </div>
                  <button type="button" data-action="ai-add-product" data-id="${esc(msg.recommendedProduct.id)}" ${msg.recommendedProduct.stockStatus === 'out_of_stock' ? 'disabled' : ''} class="inline-flex shrink-0 items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-emerald-800 disabled:bg-slate-300">
                    ${icon('plus', 'h-3 w-3')}
                    ${esc(t('Add', 'சேர்'))}
                  </button>
                </div>`
                  : ''
              }
            </div>`,
            )
            .join('')}
        </div>

        <div class="flex gap-1.5 overflow-x-auto border-t border-slate-200 bg-white px-3 py-2">
          ${QUICK_PROMPTS.map((qp) => {
            const label = t(qp.en, qp.ta);
            return `<button type="button" data-action="ai-quick" data-query="${esc(label)}" class="shrink-0 rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-700 hover:border-indigo-400 hover:bg-indigo-50">${esc(label)}</button>`;
          }).join('')}
        </div>

        <form id="ai-form" class="flex items-center gap-2 border-t border-slate-200 bg-white p-3">
          <button type="button" data-action="ai-voice" title="Speak to AI Assistant" class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all ${state.aiListening ? 'voice-pulse bg-emerald-600 text-white' : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'}">
            ${icon('mic', 'h-4 w-4')}
          </button>
          <input id="ai-input" type="text" value="${esc(state.aiInput)}" placeholder="${esc(t('Ask anything in English or Tamil...', 'தமிழ் அல்லது ஆங்கிலத்தில் கேளுங்கள்...'))}" class="flex-1 rounded-full border border-slate-300 bg-slate-50 px-4 py-2 text-xs text-slate-900 focus:border-indigo-600 focus:bg-white focus:outline-none" />
          <button type="submit" class="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-indigo-700 text-white hover:bg-indigo-800">${icon('send', 'h-4 w-4')}</button>
        </form>
      </aside>
    </div>
  `;
}

function renderAdminModal() {
  if (!state.isAdminOpen) return '';
  const unreadFeedback = state.adminFeedbackList.filter((f) => !f.isRead).length;
  const filteredOrders =
    state.adminOrderFilter === 'all'
      ? state.adminOrdersList
      : state.adminOrdersList.filter((o) => o.status === state.adminOrderFilter);

  let bodyHtml = '';
  if (!state.verifiedPin) {
    bodyHtml = `
      <form id="admin-pin-form" class="mx-auto flex w-full max-w-sm flex-col items-center justify-center p-10 text-center">
        <div class="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-800">${icon('lock', 'h-6 w-6')}</div>
        <h3 class="mt-4 text-lg font-extrabold text-slate-900">Owner Login</h3>
        <p class="mt-1 text-xs text-slate-500">Enter your Owner PIN to manage the entire website. (Default PIN: <strong>1234</strong>)</p>
        <input id="admin-pin-input" type="password" value="${esc(state.adminPinInput)}" placeholder="Enter PIN (1234)" class="mt-4 w-full rounded-xl border border-slate-300 px-4 py-2.5 text-center text-base font-bold tracking-widest focus:border-emerald-600 focus:outline-none" />
        ${state.adminAuthError ? `<p class="mt-2 text-xs font-semibold text-rose-600">${esc(state.adminAuthError)}</p>` : ''}
        <button type="submit" class="mt-4 w-full rounded-xl bg-emerald-700 py-2.5 text-sm font-bold text-white hover:bg-emerald-800">Unlock Owner Panel</button>
      </form>
    `;
  } else {
    let tabContent = '';
    if (state.adminTab === 'products' && !state.editingProduct) {
      tabContent = `
        <div class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-extrabold text-slate-900">Products, Quick Price &amp; Stock Manager</h3>
              <p class="text-xs text-slate-500">Quickly update price, stock count, or availability inline, or click Edit for full Tamil/English details &amp; extra pack sizes.</p>
            </div>
            <button type="button" data-action="admin-new-product" class="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800">
              ${icon('plus', 'h-4 w-4')}
              Add Product
            </button>
          </div>
          <div class="space-y-3">
            ${state.products
              .map((p) => {
                const q = state.quickEdits[p.id] || {
                  stockStatus: p.stockStatus,
                  price: p.variants[0]?.price ?? 0,
                  stockCount: p.variants[0]?.stockCount ?? 0,
                };
                return `
                <div class="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-slate-50 p-4 lg:flex-row lg:items-center">
                  <div class="flex items-center gap-3">
                    <img src="${esc(p.image)}" alt="${esc(p.nameEn)}" class="h-14 w-14 shrink-0 rounded-xl bg-white object-contain p-1" />
                    <div>
                      <p class="text-sm font-bold text-slate-900">${esc(p.nameEn)} <span class="text-slate-500">· ${esc(p.nameTa)}</span></p>
                      <p class="text-xs text-slate-600">${esc(p.variants[0]?.labelEn || '')} (${p.variants.length} ${p.variants.length === 1 ? 'pack' : 'packs'})</p>
                    </div>
                  </div>
                  <div class="flex flex-wrap items-center gap-2">
                    <select data-quick-status="${esc(p.id)}" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold">
                      <option value="in_stock" ${q.stockStatus === 'in_stock' ? 'selected' : ''}>In Stock</option>
                      <option value="low_stock" ${q.stockStatus === 'low_stock' ? 'selected' : ''}>Limited Stock</option>
                      <option value="out_of_stock" ${q.stockStatus === 'out_of_stock' ? 'selected' : ''}>Out of Stock</option>
                    </select>
                    <label class="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs">
                      <span class="font-semibold text-slate-500">₹</span>
                      <input type="number" data-quick-price="${esc(p.id)}" value="${q.price}" class="w-14 font-bold text-slate-900 focus:outline-none" />
                    </label>
                    <label class="flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs">
                      <span class="text-slate-500">Qty:</span>
                      <input type="number" data-quick-qty="${esc(p.id)}" value="${q.stockCount}" class="w-12 font-bold text-slate-900 focus:outline-none" />
                    </label>
                    <button type="button" data-action="admin-quick-save" data-id="${esc(p.id)}" class="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-800">${icon('save', 'h-3.5 w-3.5')} Save</button>
                    <button type="button" data-action="admin-edit-product" data-id="${esc(p.id)}" class="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100">${icon('edit3', 'h-3.5 w-3.5')} Full Edit</button>
                    <button type="button" data-action="admin-delete-product" data-id="${esc(p.id)}" class="rounded-lg border border-slate-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50" title="Delete product">${icon('trash2', 'h-4 w-4')}</button>
                  </div>
                </div>`;
              })
              .join('')}
          </div>
        </div>
      `;
    } else if (state.adminTab === 'products' && state.editingProduct) {
      const ep = state.editingProduct;
      tabContent = `
        <form id="admin-product-form" class="space-y-4">
          <div class="flex items-center justify-between">
            <h3 class="text-base font-extrabold text-slate-900">${state.isNewProduct ? 'Add New Chemical Product' : `Edit: ${esc(ep.nameEn)}`}</h3>
            <button type="button" data-action="admin-cancel-product" class="text-xs font-bold text-slate-600 hover:underline">Cancel</button>
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <input data-ep-field="nameEn" type="text" required placeholder="Name (English)" value="${esc(ep.nameEn || '')}" class="rounded-xl border border-slate-300 px-3 py-2 text-xs" />
            <input data-ep-field="nameTa" type="text" required placeholder="Name (Tamil / தமிழ்)" value="${esc(ep.nameTa || '')}" class="rounded-xl border border-slate-300 px-3 py-2 text-xs" />
            <input data-ep-field="categoryEn" type="text" placeholder="Category (English)" value="${esc(ep.categoryEn || '')}" class="rounded-xl border border-slate-300 px-3 py-2 text-xs" />
            <input data-ep-field="categoryTa" type="text" placeholder="Category (Tamil)" value="${esc(ep.categoryTa || '')}" class="rounded-xl border border-slate-300 px-3 py-2 text-xs" />
            <select data-ep-field="stockStatus" class="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold">
              <option value="in_stock" ${ep.stockStatus === 'in_stock' ? 'selected' : ''}>In Stock</option>
              <option value="low_stock" ${ep.stockStatus === 'low_stock' ? 'selected' : ''}>Limited Stock</option>
              <option value="out_of_stock" ${ep.stockStatus === 'out_of_stock' ? 'selected' : ''}>Out of Stock</option>
            </select>
            <select data-ep-field="image" class="rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold">
              ${IMAGE_CHOICES.map((img) => `<option value="${esc(img.value)}" ${ep.image === img.value ? 'selected' : ''}>Icon: ${esc(img.label)}</option>`).join('')}
            </select>
            <input data-ep-field="deliveryDaysInStock" type="text" placeholder="Delivery Days (In Stock, e.g. 1–2 days)" value="${esc(ep.deliveryDaysInStock || '')}" class="rounded-xl border border-slate-300 px-3 py-2 text-xs" />
            <input data-ep-field="deliveryDaysLowStock" type="text" placeholder="Delivery Days (Limited Stock, e.g. 3–4 days)" value="${esc(ep.deliveryDaysLowStock || '')}" class="rounded-xl border border-slate-300 px-3 py-2 text-xs" />
          </div>
          <div class="grid gap-3 sm:grid-cols-2">
            <textarea data-ep-field="descriptionEn" rows="2" placeholder="Description (English)" class="rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(ep.descriptionEn || '')}</textarea>
            <textarea data-ep-field="descriptionTa" rows="2" placeholder="Description (Tamil)" class="rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(ep.descriptionTa || '')}</textarea>
            <textarea data-ep-field="usageEn" rows="2" placeholder="Usage Instructions (English)" class="rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(ep.usageEn || '')}</textarea>
            <textarea data-ep-field="usageTa" rows="2" placeholder="Usage Instructions (Tamil)" class="rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(ep.usageTa || '')}</textarea>
            <textarea data-ep-field="safetyNoteEn" rows="2" placeholder="Safety Warning (English)" class="rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(ep.safetyNoteEn || '')}</textarea>
            <textarea data-ep-field="safetyNoteTa" rows="2" placeholder="Safety Warning (Tamil)" class="rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(ep.safetyNoteTa || '')}</textarea>
          </div>
          <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div class="mb-3 flex items-center justify-between">
              <p class="text-xs font-extrabold text-slate-900">Pack Sizes, Prices (₹) &amp; Stock Count</p>
              <button type="button" data-action="admin-add-variant" class="rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-emerald-700 shadow-xs">+ Add Pack Size</button>
            </div>
            <div class="space-y-2">
              ${(ep.variants || [])
                .map(
                  (v, idx) => `
                <div class="grid grid-cols-2 gap-2 sm:grid-cols-6">
                  <input data-var-idx="${idx}" data-var-field="labelEn" type="text" placeholder="Label EN" value="${esc(v.labelEn)}" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <input data-var-idx="${idx}" data-var-field="labelTa" type="text" placeholder="Label TA" value="${esc(v.labelTa)}" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <input data-var-idx="${idx}" data-var-field="volumeMl" type="number" placeholder="ml / g" value="${v.volumeMl}" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <input data-var-idx="${idx}" data-var-field="price" type="number" placeholder="Price ₹" value="${v.price}" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <input data-var-idx="${idx}" data-var-field="stockCount" type="number" placeholder="Stock qty" value="${v.stockCount}" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs" />
                  <button type="button" data-action="admin-remove-variant" data-idx="${idx}" class="rounded-lg bg-rose-50 px-2 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100">Remove</button>
                </div>`,
                )
                .join('')}
            </div>
          </div>
          <button type="submit" class="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-6 py-2.5 text-xs font-bold text-white hover:bg-emerald-800">${icon('save', 'h-4 w-4')} Save Product Changes</button>
        </form>
      `;
    } else if (state.adminTab === 'users') {
      const u = state.adminUsersSummary;
      tabContent = `
        <div class="space-y-5">
          <div class="grid gap-4 sm:grid-cols-2">
            <div class="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
              <p class="text-xs font-bold text-emerald-800 uppercase">Currently Logged-In Users</p>
              <p class="mt-1 text-3xl font-extrabold text-emerald-900">${u.loggedInCount}</p>
              <p class="mt-1 text-xs text-emerald-700">${u.loggedInUsers.length > 0 ? `Names: ${esc(u.loggedInUsers.map((x) => x.name).join(', '))}` : 'No customers currently logged in'}</p>
            </div>
            <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4">
              <p class="text-xs font-bold text-slate-600 uppercase">Total Registered Customers</p>
              <p class="mt-1 text-3xl font-extrabold text-slate-900">${u.totalCount}</p>
              <p class="mt-1 text-xs text-slate-500">All customer accounts created in your store</p>
            </div>
          </div>
          <div>
            <h3 class="mb-2 text-sm font-extrabold text-slate-900">Active Logged-In Customers (${u.loggedInCount})</h3>
            ${
              u.loggedInUsers.length === 0
                ? `<div class="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">No users are currently logged in.</div>`
                : `<div class="space-y-2">
                    ${u.loggedInUsers
                      .map(
                        (usr) => `
                      <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-white p-3.5">
                        <div class="flex items-center gap-3">
                          <span class="h-2.5 w-2.5 rounded-full bg-emerald-500"></span>
                          <div>
                            <p class="text-sm font-bold text-slate-900">${esc(usr.name)}</p>
                            <p class="text-xs text-slate-500">Mobile: ${esc(usr.phone)} · Logged in: ${new Date(usr.lastLoginAt).toLocaleString()}</p>
                          </div>
                        </div>
                        <button type="button" data-action="admin-logout-user" data-id="${esc(usr.id)}" class="rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100">Log Out User</button>
                      </div>`,
                      )
                      .join('')}
                  </div>`
            }
          </div>
          <div>
            <h3 class="mb-2 text-sm font-extrabold text-slate-900">All Registered Customer Accounts (${u.totalCount})</h3>
            ${
              u.allUsers.length === 0
                ? `<div class="rounded-2xl border border-dashed border-slate-300 p-6 text-center text-xs text-slate-500">No registered customers yet.</div>`
                : `<div class="space-y-2">
                    ${u.allUsers
                      .map(
                        (usr) => `
                      <div class="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50 p-3.5">
                        <div>
                          <div class="flex items-center gap-2">
                            <p class="text-sm font-bold text-slate-900">${esc(usr.name)}</p>
                            <span class="rounded-full px-2 py-0.5 text-[10px] font-bold ${usr.isLoggedIn ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'}">${usr.isLoggedIn ? 'Logged In' : 'Logged Out'}</span>
                          </div>
                          <p class="text-xs text-slate-500">Mobile: ${esc(usr.phone)} · Last Login: ${new Date(usr.lastLoginAt).toLocaleString()}</p>
                        </div>
                        <button type="button" data-action="admin-delete-user" data-id="${esc(usr.id)}" class="rounded-lg border border-slate-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50" title="Delete user">${icon('trash2', 'h-3.5 w-3.5')}</button>
                      </div>`,
                      )
                      .join('')}
                  </div>`
            }
          </div>
        </div>
      `;
    } else if (state.adminTab === 'feedback') {
      tabContent = `
        <div class="space-y-3">
          <p class="text-xs text-slate-600">Only you (Owner) can see these customer feedback messages. Public users only see star rating averages.</p>
          ${
            state.adminFeedbackList.length === 0
              ? `<div class="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">No private customer feedback messages yet.</div>`
              : state.adminFeedbackList
                  .map(
                    (fb) => `
                <div class="rounded-2xl border p-4 ${fb.isRead ? 'border-slate-200 bg-white' : 'border-emerald-300 bg-emerald-50/70'}">
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p class="text-sm font-bold text-slate-900">${esc(fb.customerName)} ${fb.phone ? `<span class="text-xs font-normal text-slate-500">(${esc(fb.phone)})</span>` : ''}</p>
                      <p class="text-[11px] text-slate-400">${new Date(fb.createdAt).toLocaleString()}${fb.rating ? ` · Rated ${fb.rating}/5 ★` : ''}</p>
                    </div>
                    <div class="flex items-center gap-2">
                      ${!fb.isRead ? `<button type="button" data-action="admin-read-feedback" data-id="${esc(fb.id)}" class="rounded-full bg-emerald-700 px-3 py-1 text-[11px] font-bold text-white">Mark Read</button>` : ''}
                      <button type="button" data-action="admin-delete-feedback" data-id="${esc(fb.id)}" class="rounded-lg border border-slate-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50" title="Delete feedback">${icon('trash2', 'h-3.5 w-3.5')}</button>
                    </div>
                  </div>
                  <p class="mt-2 text-sm text-slate-800">${esc(fb.message)}</p>
                </div>`,
                  )
                  .join('')
          }
        </div>
      `;
    } else if (state.adminTab === 'orders') {
      tabContent = `
        <div class="space-y-4">
          <div class="flex flex-wrap gap-2">
            ${['all', 'new', 'confirmed', 'delivered']
              .map(
                (st) => `
              <button type="button" data-action="admin-order-filter" data-filter="${st}" class="rounded-full px-3.5 py-1 text-xs font-bold capitalize ${state.adminOrderFilter === st ? 'bg-emerald-700 text-white' : 'border border-slate-200 bg-white text-slate-700'}">${st}</button>`,
              )
              .join('')}
          </div>
          ${
            filteredOrders.length === 0
              ? `<div class="rounded-2xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">No matching customer orders yet.</div>`
              : filteredOrders
                  .map((ord) => {
                    const cleanCustPhone = ord.customerPhone.replace(/[^\d]/g, '');
                    const waPhone = cleanCustPhone.length === 10 ? `91${cleanCustPhone}` : cleanCustPhone;
                    return `
                  <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p class="text-sm font-extrabold text-slate-900">${esc(ord.orderCode)} — ${esc(ord.customerName)} (${esc(ord.customerPhone)})</p>
                        <p class="text-xs text-slate-600">${esc(ord.deliveryZoneLabel)}${ord.customerAddress ? ` · ${esc(ord.customerAddress)}` : ''}</p>
                      </div>
                      <div class="flex items-center gap-2">
                        <a href="https://wa.me/${esc(waPhone)}" target="_blank" rel="noreferrer" class="inline-flex items-center gap-1 rounded-lg bg-green-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-green-700">${icon('messageCircle', 'h-3.5 w-3.5')} Reply</a>
                        <select data-order-status="${esc(ord.id)}" class="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-bold">
                          <option value="new" ${ord.status === 'new' ? 'selected' : ''}>New</option>
                          <option value="confirmed" ${ord.status === 'confirmed' ? 'selected' : ''}>Confirmed</option>
                          <option value="delivered" ${ord.status === 'delivered' ? 'selected' : ''}>Delivered</option>
                        </select>
                        <button type="button" data-action="admin-delete-order" data-id="${esc(ord.id)}" class="rounded-lg border border-slate-200 bg-white p-1.5 text-rose-600 hover:bg-rose-50" title="Delete order">${icon('trash2', 'h-3.5 w-3.5')}</button>
                      </div>
                    </div>
                    <div class="mt-2 flex flex-wrap gap-1.5">
                      ${ord.items.map((i) => `<span class="rounded-md bg-white px-2 py-1 text-xs font-medium text-slate-700">${esc(i.nameEn)} (${esc(i.labelEn)}) × ${i.quantity} = ₹${i.lineTotal}</span>`).join('')}
                    </div>
                    <p class="mt-2 text-xs font-bold text-emerald-800">Total: ₹${ord.totalAmount} · ETA: ${esc(ord.estimatedDeliveryEn)}</p>
                  </div>`;
                  })
                  .join('')
          }
        </div>
      `;
    } else if (state.adminTab === 'settings' && state.settingsForm) {
      const sf = state.settingsForm;
      tabContent = `
        <form id="admin-settings-form" class="space-y-5">
          <div class="grid gap-4 sm:grid-cols-2">
            <div><label class="mb-1 block text-xs font-bold text-slate-700">Business Name (English)</label><input data-sf-field="brandNameEn" type="text" value="${esc(sf.brandNameEn)}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
            <div><label class="mb-1 block text-xs font-bold text-slate-700">Business Name (Tamil)</label><input data-sf-field="brandNameTa" type="text" value="${esc(sf.brandNameTa)}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
            <div><label class="mb-1 block text-xs font-bold text-slate-700">Owner WhatsApp Number (with 91 country code)</label><input data-sf-field="whatsappNumber" type="text" value="${esc(sf.whatsappNumber)}" placeholder="919876543210" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold" /></div>
            <div><label class="mb-1 block text-xs font-bold text-slate-700">New Owner PIN (leave blank to keep current)</label><input data-sf-field="newPin" type="password" value="${esc(sf.newPin || '')}" placeholder="Min 4 characters" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" /></div>
          </div>
          <div class="grid gap-4 sm:grid-cols-2">
            <div><label class="mb-1 block text-xs font-bold text-slate-700">Home Pickup Address (English)</label><textarea data-sf-field="pickupAddressEn" rows="2" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(sf.pickupAddressEn)}</textarea></div>
            <div><label class="mb-1 block text-xs font-bold text-slate-700">Home Pickup Address (Tamil)</label><textarea data-sf-field="pickupAddressTa" rows="2" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(sf.pickupAddressTa)}</textarea></div>
            <div><label class="mb-1 block text-xs font-bold text-slate-700">No-Shop Notice (English)</label><textarea data-sf-field="noShopNoticeEn" rows="2" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(sf.noShopNoticeEn)}</textarea></div>
            <div><label class="mb-1 block text-xs font-bold text-slate-700">No-Shop Notice (Tamil)</label><textarea data-sf-field="noShopNoticeTa" rows="2" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs">${esc(sf.noShopNoticeTa)}</textarea></div>
          </div>
          <div>
            <label class="mb-1 block text-xs font-bold text-slate-700">Google Maps Search / Pin Query for Your Home</label>
            <input data-sf-field="mapQuery" type="text" value="${esc(sf.mapQuery)}" class="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs" />
          </div>
          <div class="rounded-2xl border border-slate-200 bg-slate-50 p-4">
            <div class="mb-3 flex items-center justify-between">
              <p class="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">${icon('truck', 'h-4 w-4 text-emerald-700')} Delivery Areas, Fees (₹) &amp; Stock ETA</p>
              <button type="button" data-action="admin-add-zone" class="rounded-lg bg-white px-2.5 py-1 text-xs font-bold text-emerald-700 shadow-xs">+ Add Area</button>
            </div>
            <div class="space-y-3">
              ${sf.deliveryZones
                .map(
                  (z, idx) => `
                <div class="grid gap-2 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-3">
                  <input data-zone-idx="${idx}" data-zone-field="nameEn" type="text" placeholder="Area Name (EN)" value="${esc(z.nameEn)}" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <input data-zone-idx="${idx}" data-zone-field="nameTa" type="text" placeholder="Area Name (TA)" value="${esc(z.nameTa)}" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <div class="flex gap-2">
                    <input data-zone-idx="${idx}" data-zone-field="fee" type="number" placeholder="Fee ₹" value="${z.fee}" class="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-bold" />
                    ${sf.deliveryZones.length > 1 ? `<button type="button" data-action="admin-remove-zone" data-idx="${idx}" class="rounded-lg bg-rose-50 px-2 text-xs font-semibold text-rose-600">Remove</button>` : ''}
                  </div>
                  <input data-zone-idx="${idx}" data-zone-field="etaInStockEn" type="text" placeholder="In-Stock ETA (EN)" value="${esc(z.etaInStockEn)}" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <input data-zone-idx="${idx}" data-zone-field="etaInStockTa" type="text" placeholder="In-Stock ETA (TA)" value="${esc(z.etaInStockTa)}" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                  <input data-zone-idx="${idx}" data-zone-field="etaLowStockEn" type="text" placeholder="Low-Stock ETA (EN)" value="${esc(z.etaLowStockEn)}" class="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs" />
                </div>`,
                )
                .join('')}
            </div>
          </div>
          <button type="submit" class="inline-flex items-center gap-2 rounded-xl bg-emerald-700 px-6 py-2.5 text-xs font-bold text-white hover:bg-emerald-800">${icon('save', 'h-4 w-4')} Save All Store Settings</button>
        </form>
      `;
    }

    bodyHtml = `
      <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50 px-6 py-2.5">
        <div class="flex flex-wrap gap-2">
          <button type="button" data-action="admin-tab" data-tab="products" class="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold ${state.adminTab === 'products' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-200'}">${icon('package', 'h-3.5 w-3.5')} Products &amp; Stock (${state.products.length})</button>
          <button type="button" data-action="admin-tab" data-tab="users" class="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold ${state.adminTab === 'users' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-200'}">${icon('users', 'h-3.5 w-3.5')} Logged-In Users (${state.adminUsersSummary.loggedInCount})</button>
          <button type="button" data-action="admin-tab" data-tab="feedback" class="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold ${state.adminTab === 'feedback' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-200'}">${icon('messageSquareLock', 'h-3.5 w-3.5')} Private Feedback (${state.adminFeedbackList.length})${unreadFeedback > 0 ? `<span class="rounded-full bg-rose-600 px-1.5 py-0.5 text-[10px] text-white">${unreadFeedback} new</span>` : ''}</button>
          <button type="button" data-action="admin-tab" data-tab="orders" class="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold ${state.adminTab === 'orders' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-200'}">${icon('shoppingBag', 'h-3.5 w-3.5')} Orders (${state.adminOrdersList.length})</button>
          <button type="button" data-action="admin-tab" data-tab="settings" class="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold ${state.adminTab === 'settings' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-200'}">${icon('settings', 'h-3.5 w-3.5')} Store, Delivery &amp; WhatsApp</button>
        </div>
        ${state.adminStatusBanner ? `<span class="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-3 py-1 text-xs font-bold text-emerald-800">${icon('check', 'h-3.5 w-3.5')} ${esc(state.adminStatusBanner)}</span>` : ''}
      </div>
      <div class="flex-1 overflow-y-auto p-6">${tabContent}</div>
    `;
  }

  return `
    <div data-action="close-admin" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-3 backdrop-blur-xs sm:p-6">
      <div data-stop="true" class="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl">
        <div class="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-6 py-4 text-white">
          <div class="flex items-center gap-2.5">
            ${icon('lock', 'h-5 w-5 text-emerald-400')}
            <div>
              <h2 class="text-base font-extrabold">${esc(t(UI_TEXT.adminOwnerTitle.en, UI_TEXT.adminOwnerTitle.ta))}</h2>
              <p class="text-[11px] text-slate-300">Full Owner Access: Products, Prices, Stock, Delivery Zones, WhatsApp, Address &amp; Private Feedback</p>
            </div>
          </div>
          <button type="button" data-action="close-admin" aria-label="Close Admin Panel" class="rounded-full p-1.5 text-slate-300 hover:bg-slate-800 hover:text-white">${icon('x', 'h-5 w-5')}</button>
        </div>
        ${bodyHtml}
      </div>
    </div>
  `;
}

function render() {
  const root = document.getElementById('app');
  if (!root) return;

  if (state.loading) {
    root.innerHTML = `
      <div class="flex min-h-screen items-center justify-center bg-slate-50">
        <div class="text-center">
          <div class="mx-auto h-10 w-10 animate-spin rounded-full border-4 border-emerald-700 border-t-transparent"></div>
          <p class="mt-3 text-xs font-bold text-slate-600">Loading store...</p>
        </div>
      </div>
    `;
    return;
  }

  const pageHtml = state.currentUser ? renderStorefront() : renderLoginGate();
  root.innerHTML =
    pageHtml +
    renderProductDetailModal() +
    renderCartDrawer() +
    renderMyOrdersDrawer() +
    renderAssistantDrawer() +
    renderAdminModal();
}

function updateCatalogOnly() {
  const el = document.getElementById('catalog-section');
  if (el) {
    el.innerHTML = renderCatalogInner();
  }
}

// ==================== GLOBAL EVENT DELEGATION ====================

document.addEventListener('input', (e) => {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.id === 'catalog-search') {
    state.search = target.value;
    updateCatalogOnly();
  } else if (target.id === 'login-name') {
    state.loginName = target.value;
  } else if (target.id === 'login-phone') {
    state.loginPhone = target.value;
  } else if (target.id === 'login-password') {
    state.loginPassword = target.value;
  } else if (target.id === 'cart-name') {
    state.cartForm.customerName = target.value;
  } else if (target.id === 'cart-phone') {
    state.cartForm.customerPhone = target.value;
  } else if (target.id === 'cart-address') {
    state.cartForm.customerAddress = target.value;
  } else if (target.id === 'cart-notes') {
    state.cartForm.notes = target.value;
  } else if (target.id === 'fb-name') {
    state.feedbackForm.customerName = target.value;
  } else if (target.id === 'fb-phone') {
    state.feedbackForm.phone = target.value;
  } else if (target.id === 'fb-message') {
    state.feedbackForm.message = target.value;
  } else if (target.id === 'ai-input') {
    state.aiInput = target.value;
  } else if (target.id === 'admin-pin-input') {
    state.adminPinInput = target.value;
  } else if (target.dataset.quickPrice) {
    const pid = target.dataset.quickPrice;
    if (state.quickEdits[pid]) state.quickEdits[pid].price = Number(target.value);
  } else if (target.dataset.quickQty) {
    const pid = target.dataset.quickQty;
    if (state.quickEdits[pid]) state.quickEdits[pid].stockCount = Number(target.value);
  } else if (target.dataset.epField && state.editingProduct) {
    state.editingProduct[target.dataset.epField] = target.value;
  } else if (target.dataset.varIdx !== undefined && state.editingProduct) {
    const idx = Number(target.dataset.varIdx);
    const field = target.dataset.varField;
    const isNum = field === 'volumeMl' || field === 'price' || field === 'stockCount';
    state.editingProduct.variants[idx][field] = isNum ? Number(target.value) : target.value;
  } else if (target.dataset.sfField && state.settingsForm) {
    state.settingsForm[target.dataset.sfField] = target.value;
  } else if (target.dataset.zoneIdx !== undefined && state.settingsForm) {
    const idx = Number(target.dataset.zoneIdx);
    const field = target.dataset.zoneField;
    state.settingsForm.deliveryZones[idx][field] = field === 'fee' ? Number(target.value) : target.value;
  }
});

document.addEventListener('change', async (e) => {
  const target = e.target;
  if (!(target instanceof HTMLElement)) return;

  if (target.id === 'only-in-stock-chk') {
    state.onlyInStock = target.checked;
    updateCatalogOnly();
  } else if (target.id === 'cart-zone') {
    state.cartForm.deliveryZoneId = target.value;
    render();
  } else if (target.id === 'fb-product') {
    state.feedbackForm.productId = target.value;
  } else if (target.dataset.quickStatus) {
    const pid = target.dataset.quickStatus;
    if (state.quickEdits[pid]) state.quickEdits[pid].stockStatus = target.value;
  } else if (target.dataset.epField && state.editingProduct) {
    state.editingProduct[target.dataset.epField] = target.value;
  } else if (target.dataset.orderStatus && state.verifiedPin) {
    const orderId = target.dataset.orderStatus;
    const status = target.value;
    await apiAdminUpdateOrderStatus(state.verifiedPin, orderId, status);
    await loadOwnerData(state.verifiedPin);
    flashAdminBanner(`Order marked as ${status}`);
  }
});

document.addEventListener('submit', async (e) => {
  const form = e.target;
  if (!(form instanceof HTMLFormElement)) return;

  if (form.id === 'login-form') {
    e.preventDefault();
    state.loginSubmitting = true;
    state.loginError = '';
    render();
    try {
      const user =
        state.loginMode === 'register'
          ? await apiRegisterUser({
              name: state.loginName,
              phone: state.loginPhone,
              password: state.loginPassword,
            })
          : await apiLoginUser({
              phone: state.loginPhone,
              password: state.loginPassword,
            });
      state.currentUser = user;
      syncUserDefaults();
    } catch (err) {
      state.loginError = err instanceof Error ? err.message : 'Login failed';
    } finally {
      state.loginSubmitting = false;
      render();
    }
  } else if (form.id === 'cart-checkout-form') {
    e.preventDefault();
    const zones = state.settings?.deliveryZones || [];
    const activeZone = zones.find((z) => z.id === state.cartForm.deliveryZoneId) || zones[0];
    if (!activeZone || state.cart.length === 0) return;

    state.cartSubmitting = true;
    state.cartError = '';
    render();
    try {
      const conf = await apiPlaceOrder({
        customerName: state.cartForm.customerName,
        customerPhone: state.cartForm.customerPhone,
        deliveryZoneId: activeZone.id,
        customerAddress: state.cartForm.customerAddress,
        notes: state.cartForm.notes,
        items: state.cart.map((i) => ({
          productId: i.product.id,
          variantId: i.variant.id,
          quantity: i.quantity,
        })),
      });
      state.cartConfirmation = conf;
      state.recentOrderBanner = conf;
      state.cart = [];
      await fetchAllData();

      if ('Notification' in window) {
        if (Notification.permission === 'granted') {
          new Notification(t(UI_TEXT.orderPlacedSuccess.en, UI_TEXT.orderPlacedSuccess.ta), {
            body: `${conf.orderCode} · ${t(conf.estimatedDeliveryEn, conf.estimatedDeliveryTa)}`,
          });
        } else if (Notification.permission === 'default') {
          Notification.requestPermission().catch(() => {});
        }
      }
      window.open(conf.whatsappUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      state.cartError = err instanceof Error ? err.message : 'Order failed';
    } finally {
      state.cartSubmitting = false;
      render();
    }
  } else if (form.id === 'feedback-form') {
    e.preventDefault();
    state.feedbackSubmitting = true;
    state.feedbackError = '';
    state.feedbackSuccess = '';
    render();
    try {
      const res = await apiSubmitFeedback({
        customerName: state.feedbackForm.customerName,
        phone: state.feedbackForm.phone,
        productId: state.feedbackForm.productId || null,
        rating: state.feedbackForm.rating,
        message: state.feedbackForm.message,
      });
      state.feedbackSuccess = t(res.messageEn, res.messageTa);
      state.feedbackForm.message = '';
      await fetchAllData();
    } catch (err) {
      state.feedbackError = err instanceof Error ? err.message : 'Something went wrong';
    } finally {
      state.feedbackSubmitting = false;
      render();
    }
  } else if (form.id === 'ai-form') {
    e.preventDefault();
    sendAIMessage();
  } else if (form.id === 'admin-pin-form') {
    e.preventDefault();
    state.adminAuthError = '';
    const ok = await apiAdminVerify(state.adminPinInput);
    if (!ok) {
      state.adminAuthError = 'Incorrect PIN (Default PIN is 1234)';
      render();
      return;
    }
    state.verifiedPin = state.adminPinInput;
    if (state.settings) {
      state.settingsForm = JSON.parse(JSON.stringify({ ...state.settings, newPin: '' }));
    }
    await loadOwnerData(state.verifiedPin);
  } else if (form.id === 'admin-product-form') {
    e.preventDefault();
    if (!state.verifiedPin || !state.editingProduct) return;
    const ok = await apiAdminSaveProduct(
      state.verifiedPin,
      state.editingProduct,
      state.isNewProduct,
    );
    if (ok) {
      const wasNew = state.isNewProduct;
      state.editingProduct = null;
      await fetchAllData();
      flashAdminBanner(wasNew ? 'Product added!' : 'Product updated!');
    }
  } else if (form.id === 'admin-settings-form') {
    e.preventDefault();
    if (!state.verifiedPin || !state.settingsForm) return;
    const updated = await apiAdminSaveSettings(state.verifiedPin, state.settingsForm);
    if (state.settingsForm.newPin && state.settingsForm.newPin.trim().length >= 4) {
      state.verifiedPin = state.settingsForm.newPin.trim();
    }
    state.settingsForm = JSON.parse(JSON.stringify({ ...updated, newPin: '' }));
    await fetchAllData();
    flashAdminBanner('All website, WhatsApp, address & delivery settings saved!');
  }
});

document.addEventListener('click', async (e) => {
  const target = e.target;
  if (!(target instanceof Element)) return;

  const actionEl = target.closest('[data-action]');
  if (!actionEl) return;

  // Prevent backdrop click when clicking inside dialog
  if (target.closest('[data-stop="true"]') && actionEl.contains(target.closest('[data-stop="true"]')) && actionEl === target.closest('[data-action]')) {
    // Only stop if the actionEl itself IS the backdrop outside data-stop
  }
  const stopEl = target.closest('[data-stop="true"]');
  if (stopEl && !stopEl.contains(actionEl)) {
    return;
  }

  const action = actionEl.dataset.action;

  if (action === 'set-lang') {
    state.langMode = actionEl.dataset.lang === 'ta' ? 'ta' : 'en';
    render();
  } else if (action === 'login-tab') {
    state.loginMode = actionEl.dataset.mode === 'login' ? 'login' : 'register';
    state.loginError = '';
    render();
  } else if (action === 'listen-login') {
    speakText(
      state.langMode === 'ta'
        ? 'வணக்கம்! கடைக்குள் செல்ல உங்கள் பெயர், மொபைல் எண் மற்றும் கடவுச்சொல்லை உள்ளிட்டு உள்நுழையவும்.'
        : 'Welcome! Please sign up or log in with your name and mobile number to enter the store and view products.',
      state.langMode === 'ta' ? 'ta-IN' : 'en-IN',
    );
  } else if (action === 'logout') {
    await apiLogoutUser();
    state.currentUser = null;
    state.cart = [];
    state.isCartOpen = false;
    state.isMyOrdersOpen = false;
    state.recentOrderBanner = null;
    render();
  } else if (action === 'clear-search') {
    state.search = '';
    render();
  } else if (action === 'toggle-voice') {
    toggleVoiceSearch();
  } else if (action === 'listen-hero') {
    speakText(
      state.langMode === 'ta' ? UI_TEXT.heroSubtitle.ta : UI_TEXT.heroSubtitle.en,
      state.langMode === 'ta' ? 'ta-IN' : 'en-IN',
    );
  } else if (action === 'select-category') {
    state.selectedCategory = actionEl.dataset.cat || 'All';
    updateCatalogOnly();
  } else if (action === 'reset-filters') {
    state.search = '';
    state.selectedCategory = 'All';
    state.onlyInStock = false;
    render();
  } else if (action === 'select-variant') {
    const pid = actionEl.dataset.product;
    const vid = actionEl.dataset.variant;
    if (pid && vid) {
      state.selectedVariants[pid] = vid;
      updateCatalogOnly();
    }
  } else if (action === 'listen-product') {
    const prod = state.products.find((p) => p.id === actionEl.dataset.id);
    if (prod) speakProductSummary(prod, getActiveVariant(prod), state.langMode);
  } else if (action === 'add-to-cart') {
    const prod = state.products.find((p) => p.id === actionEl.dataset.id);
    if (prod) {
      addToCart(prod, getActiveVariant(prod));
      render();
    }
  } else if (action === 'rate-product') {
    const pid = actionEl.dataset.id;
    const star = Number(actionEl.dataset.star);
    if (pid && star >= 1 && star <= 5) {
      const updated = await apiRateProduct(pid, star);
      if (updated) {
        state.products = state.products.map((p) => (p.id === updated.id ? updated : p));
        updateCatalogOnly();
      }
    }
  } else if (action === 'open-product') {
    const prod = state.products.find((p) => p.id === actionEl.dataset.id);
    if (prod) {
      state.activeProductId = prod.id;
      state.activeModalVariantId = getActiveVariant(prod)?.id || '';
      render();
    }
  } else if (action === 'close-product-modal') {
    if (target.closest('[data-stop="true"]') && !target.closest('button[data-action="close-product-modal"]')) return;
    state.activeProductId = null;
    render();
  } else if (action === 'select-modal-variant') {
    state.activeModalVariantId = actionEl.dataset.variant || '';
    render();
  } else if (action === 'listen-modal-product') {
    const prod = state.products.find((p) => p.id === state.activeProductId);
    if (prod) {
      const v = prod.variants.find((x) => x.id === state.activeModalVariantId) || prod.variants[0];
      if (v) speakProductSummary(prod, v, state.langMode);
    }
  } else if (action === 'modal-add-to-cart') {
    const prod = state.products.find((p) => p.id === state.activeProductId);
    if (prod) {
      const v = prod.variants.find((x) => x.id === state.activeModalVariantId) || prod.variants[0];
      addToCart(prod, v);
      state.activeProductId = null;
      render();
    }
  } else if (action === 'open-cart') {
    state.isCartOpen = true;
    render();
  } else if (action === 'close-cart') {
    if (target.closest('[data-stop="true"]') && !target.closest('button[data-action="close-cart"]')) return;
    state.isCartOpen = false;
    state.cartConfirmation = null;
    state.cartError = '';
    render();
  } else if (action === 'cart-qty') {
    updateCartQty(actionEl.dataset.product, actionEl.dataset.variant, Number(actionEl.dataset.delta));
  } else if (action === 'cart-remove') {
    removeCartItem(actionEl.dataset.product, actionEl.dataset.variant);
  } else if (action === 'listen-order-confirmation' && state.cartConfirmation) {
    const c = state.cartConfirmation;
    const msg =
      state.langMode === 'ta'
        ? `உங்கள் ஆர்டர் ${c.orderCode} வெற்றிகரமாக பதிவு செய்யப்பட்டது. ${c.estimatedDeliveryTa}. மொத்த தொகை ${c.totalAmount} ரூபாய்.`
        : `Your order ${c.orderCode} is placed successfully. Expected delivery: ${c.estimatedDeliveryEn}. Total amount ${c.totalAmount} rupees.`;
    speakText(msg, state.langMode === 'ta' ? 'ta-IN' : 'en-IN');
  } else if (action === 'open-my-orders') {
    state.isMyOrdersOpen = true;
    state.myOrdersLoading = true;
    render();
    try {
      state.myOrders = await apiGetMyOrders();
    } finally {
      state.myOrdersLoading = false;
      render();
    }
  } else if (action === 'close-my-orders') {
    if (target.closest('[data-stop="true"]') && !target.closest('button[data-action="close-my-orders"]')) return;
    state.isMyOrdersOpen = false;
    render();
  } else if (action === 'open-assistant') {
    state.isAssistantOpen = true;
    render();
  } else if (action === 'close-assistant') {
    if (target.closest('[data-stop="true"]') && !target.closest('button[data-action="close-assistant"]')) return;
    state.isAssistantOpen = false;
    render();
  } else if (action === 'ai-quick') {
    sendAIMessage(actionEl.dataset.query);
  } else if (action === 'ai-read-aloud') {
    const msg = state.aiMessages[Number(actionEl.dataset.idx)];
    if (msg) speakText(msg.text, state.langMode === 'ta' ? 'ta-IN' : 'en-IN');
  } else if (action === 'ai-add-product') {
    const prod = state.products.find((p) => p.id === actionEl.dataset.id);
    if (prod && prod.variants[0]) {
      addToCart(prod, prod.variants[0]);
      render();
    }
  } else if (action === 'ai-voice') {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      sendAIMessage('Show all 5 product prices');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = state.langMode === 'ta' ? 'ta-IN' : 'en-IN';
    rec.interimResults = false;
    state.aiListening = true;
    render();
    rec.onresult = (ev) => {
      const text = ev.results[0]?.[0]?.transcript || '';
      state.aiListening = false;
      if (text) sendAIMessage(text);
      else render();
    };
    rec.onerror = () => {
      state.aiListening = false;
      render();
    };
    rec.onend = () => {
      state.aiListening = false;
      render();
    };
    rec.start();
  } else if (action === 'set-fb-rating') {
    state.feedbackForm.rating = Number(actionEl.dataset.rating) || 5;
    render();
  } else if (action === 'open-admin') {
    state.isAdminOpen = true;
    if (state.settings && !state.settingsForm) {
      state.settingsForm = JSON.parse(JSON.stringify({ ...state.settings, newPin: '' }));
    }
    render();
    if (state.verifiedPin) {
      await loadOwnerData(state.verifiedPin);
    }
  } else if (action === 'close-admin') {
    if (target.closest('[data-stop="true"]') && !target.closest('button[data-action="close-admin"]')) return;
    state.isAdminOpen = false;
    render();
  } else if (action === 'admin-tab') {
    state.adminTab = actionEl.dataset.tab || 'products';
    state.editingProduct = null;
    render();
  } else if (action === 'admin-quick-save' && state.verifiedPin) {
    const pid = actionEl.dataset.id;
    const prod = state.products.find((p) => p.id === pid);
    const patch = state.quickEdits[pid];
    if (prod && patch) {
      const updatedVariants = prod.variants.map((v, idx) =>
        idx === 0 ? { ...v, price: patch.price, stockCount: patch.stockCount } : v,
      );
      const ok = await apiAdminSaveProduct(
        state.verifiedPin,
        { id: prod.id, stockStatus: patch.stockStatus, variants: updatedVariants },
        false,
      );
      if (ok) {
        await fetchAllData();
        flashAdminBanner(`Updated ${prod.nameEn}!`);
      }
    }
  } else if (action === 'admin-new-product') {
    state.isNewProduct = true;
    state.editingProduct = {
      nameEn: '',
      nameTa: '',
      categoryEn: 'Floor & Disinfectant',
      categoryTa: 'தரை மற்றும் கிருமிநாசினி',
      descriptionEn: '',
      descriptionTa: '',
      usageEn: '',
      usageTa: '',
      safetyNoteEn: 'Keep out of reach of children.',
      safetyNoteTa: 'குழந்தைகள் கைக்கு எட்டாத இடத்தில் வைக்கவும்.',
      image: '/images/chem-phenoil.svg',
      stockStatus: 'in_stock',
      deliveryDaysInStock: '1–2 days',
      deliveryDaysLowStock: '3–4 days',
      isFeatured: true,
      variants: [
        {
          id: `v-${Date.now()}-1`,
          labelEn: '1 Litre',
          labelTa: '1 லிட்டர்',
          volumeMl: 1000,
          price: 50,
          stockCount: 25,
        },
      ],
    };
    render();
  } else if (action === 'admin-edit-product') {
    const prod = state.products.find((p) => p.id === actionEl.dataset.id);
    if (prod) {
      state.isNewProduct = false;
      state.editingProduct = JSON.parse(JSON.stringify(prod));
      render();
    }
  } else if (action === 'admin-cancel-product') {
    state.editingProduct = null;
    render();
  } else if (action === 'admin-add-variant' && state.editingProduct) {
    state.editingProduct.variants = [
      ...(state.editingProduct.variants || []),
      {
        id: `v-${Date.now()}`,
        labelEn: '5 Litre Can',
        labelTa: '5 லிட்டர் கேன்',
        volumeMl: 5000,
        price: 240,
        stockCount: 10,
      },
    ];
    render();
  } else if (action === 'admin-remove-variant' && state.editingProduct) {
    const idx = Number(actionEl.dataset.idx);
    state.editingProduct.variants = (state.editingProduct.variants || []).filter((_, i) => i !== idx);
    render();
  } else if (action === 'admin-delete-product' && state.verifiedPin) {
    if (!window.confirm('Delete this product?')) return;
    const ok = await apiAdminDeleteProduct(state.verifiedPin, actionEl.dataset.id);
    if (ok) {
      await fetchAllData();
      flashAdminBanner('Product deleted.');
    }
  } else if (action === 'admin-logout-user' && state.verifiedPin) {
    await apiAdminForceLogoutUser(state.verifiedPin, actionEl.dataset.id);
    await loadOwnerData(state.verifiedPin);
    await fetchAllData();
    flashAdminBanner('User logged out.');
  } else if (action === 'admin-delete-user' && state.verifiedPin) {
    if (!window.confirm('Delete this user account?')) return;
    await apiAdminDeleteUser(state.verifiedPin, actionEl.dataset.id);
    await loadOwnerData(state.verifiedPin);
    await fetchAllData();
    flashAdminBanner('User deleted.');
  } else if (action === 'admin-read-feedback' && state.verifiedPin) {
    await apiAdminMarkFeedbackRead(state.verifiedPin, actionEl.dataset.id);
    await loadOwnerData(state.verifiedPin);
  } else if (action === 'admin-delete-feedback' && state.verifiedPin) {
    await apiAdminDeleteFeedback(state.verifiedPin, actionEl.dataset.id);
    await loadOwnerData(state.verifiedPin);
    flashAdminBanner('Feedback deleted.');
  } else if (action === 'admin-order-filter') {
    state.adminOrderFilter = actionEl.dataset.filter || 'all';
    render();
  } else if (action === 'admin-delete-order' && state.verifiedPin) {
    if (!window.confirm('Remove this order record?')) return;
    await apiAdminDeleteOrder(state.verifiedPin, actionEl.dataset.id);
    await loadOwnerData(state.verifiedPin);
    flashAdminBanner('Order removed.');
  } else if (action === 'admin-add-zone' && state.settingsForm) {
    state.settingsForm.deliveryZones.push({
      id: `zone-${Date.now()}`,
      nameEn: 'New Attur Area',
      nameTa: 'புதிய ஆத்தூர் பகுதி',
      fee: 25,
      etaInStockEn: 'Within 1–2 days',
      etaInStockTa: '1–2 நாட்களுக்குள் டெலிவரி',
      etaLowStockEn: 'Within 3–4 days',
      etaLowStockTa: '3–4 நாட்களுக்குள் டெலிவரி',
    });
    render();
  } else if (action === 'admin-remove-zone' && state.settingsForm) {
    const idx = Number(actionEl.dataset.idx);
    state.settingsForm.deliveryZones = state.settingsForm.deliveryZones.filter((_, i) => i !== idx);
    render();
  }
});

// Boot application
fetchAllData();
