from django.db.models import Avg, Count
from .models import Product, ProductRating, StoreSettings

DEFAULT_DELIVERY_ZONES = [
    {
        'id': 'home-pickup',
        'nameEn': 'Home Pickup (Attur Home Location — No Shop)',
        'nameTa': 'வீட்டில் நேரில் வாங்குதல் (ஆத்தூர் வீட்டு முகவரி — கடை இல்லை)',
        'fee': 0,
        'etaInStockEn': 'Ready today (Pickup at home address)',
        'etaInStockTa': 'இன்றே தயாராகும் (வீட்டு முகவரியில் நேரில் பெறலாம்)',
        'etaLowStockEn': 'Ready in 1–2 days (Fresh batch)',
        'etaLowStockTa': '1–2 நாட்களில் தயாராகும் (புதிய தயாரிப்பு)',
    },
    {
        'id': 'attur-bus-stand',
        'nameEn': 'Attur Bus Stand Area',
        'nameTa': 'ஆத்தூர் பேருந்து நிலையம் பகுதி',
        'fee': 20,
        'etaInStockEn': 'Within 1–2 days',
        'etaInStockTa': '1–2 நாட்களுக்குள் டெலிவரி',
        'etaLowStockEn': 'Within 3–4 days (Based on stock preparation)',
        'etaLowStockTa': '3–4 நாட்களுக்குள் டெலிவரி (தயாரிப்பு பொறுத்து)',
    },
    {
        'id': 'rasipuram-kootroad',
        'nameEn': 'Attur to Rasipuram Kootroad',
        'nameTa': 'ஆத்தூர் - ராசிபுரம் கூட்ரோடு வழித்தடம்',
        'fee': 30,
        'etaInStockEn': 'Within 1–2 days',
        'etaInStockTa': '1–2 நாட்களுக்குள் டெலிவரி',
        'etaLowStockEn': 'Within 3–4 days (Based on stock preparation)',
        'etaLowStockTa': '3–4 நாட்களுக்குள் டெலிவரி (தயாரிப்பு பொறுத்து)',
    },
    {
        'id': 'attur-other',
        'nameEn': 'Other Places in Attur Town & Surroundings',
        'nameTa': 'ஆத்தூர் நகரம் மற்றும் சுற்றியுள்ள மற்ற பகுதிகள்',
        'fee': 30,
        'etaInStockEn': 'Within 2–3 days',
        'etaInStockTa': '2–3 நாட்களுக்குள் டெலிவரி',
        'etaLowStockEn': 'Within 4–5 days (Based on stock preparation)',
        'etaLowStockTa': '4–5 நாட்களுக்குள் டெலிவரி (தயாரிப்பு பொறுத்து)',
    },
]

SEED_PRODUCTS = [
    {
        'id': 'chem-phenoil',
        'name_en': 'Phenoil',
        'name_ta': 'பினாயில்',
        'category_en': 'Floor & Disinfectant',
        'category_ta': 'தரை மற்றும் கிருமிநாசினி',
        'description_en': (
            'Thick milky-white home disinfectant phenoil for daily floor mopping. '
            'Removes germs and foul odor with lasting freshness.'
        ),
        'description_ta': (
            'வீட்டுத் தரைகளை சுத்தப்படுத்தும் அடர்த்தியான வெள்ளை பினாயில். '
            'கிருமிகளை அழித்து நீண்ட நேர நறுமணம் தரும்.'
        ),
        'usage_en': 'Mix 20ml–30ml in half a bucket (5L) of water for floor mopping.',
        'usage_ta': 'அரை வாளி (5 லிட்டர்) தண்ணீரில் 20–30 மி.லி கலந்து தரை துடைக்கவும்.',
        'safety_note_en': 'Keep out of reach of children. External cleaning use only.',
        'safety_note_ta': 'குழந்தைகள் கைக்கு எட்டாத இடத்தில் வைக்கவும். வெளிப்புற சுத்தத்திற்கு மட்டும்.',
        'image': '/images/chem-phenoil.svg',
        'stock_status': 'in_stock',
        'delivery_days_in_stock': '1–2 days',
        'delivery_days_low_stock': '3–4 days',
        'is_featured': True,
        'variants': [
            {
                'id': 'phen-1l',
                'labelEn': '1 Litre',
                'labelTa': '1 லிட்டர்',
                'volumeMl': 1000,
                'price': 50,
                'stockCount': 40,
            }
        ],
    },
    {
        'id': 'chem-soap-oil',
        'name_en': 'Soap Oil',
        'name_ta': 'சோப் ஆயில்',
        'category_en': 'Soap Oil & Wash',
        'category_ta': 'சோப் ஆயில் & கழுவல்',
        'description_en': (
            'Concentrated rich-foaming soap oil ideal for vessel washing, kitchen counters, '
            'floor grease removal, and stain cleaning.'
        ),
        'description_ta': (
            'அதிக நுரை தரும் அடர் சோப் ஆயில். பாத்திரம் கழுவ, சமையலறை மற்றும் '
            'எண்ணெய் கறைகளை நீக்க சிறந்தது.'
        ),
        'usage_en': 'Dilute 1 part soap oil with 3 parts water for regular vessel and surface wash.',
        'usage_ta': '1 பங்கு சோப் ஆயிலுடன் 3 பங்கு தண்ணீர் கலந்து பயன்படுத்தவும்.',
        'safety_note_en': 'Rinse utensils thoroughly with clean water after washing.',
        'safety_note_ta': 'கழுவிய பின் பாத்திரங்களை சுத்தமான தண்ணீரில் நன்கு அலசவும்.',
        'image': '/images/chem-soap-oil.svg',
        'stock_status': 'in_stock',
        'delivery_days_in_stock': '1–2 days',
        'delivery_days_low_stock': '3–4 days',
        'is_featured': True,
        'variants': [
            {
                'id': 'soap-1l',
                'labelEn': '1 Litre',
                'labelTa': '1 லிட்டர்',
                'volumeMl': 1000,
                'price': 50,
                'stockCount': 35,
            }
        ],
    },
    {
        'id': 'chem-acid',
        'name_en': 'Acid',
        'name_ta': 'ஆசிட்',
        'category_en': 'Toilet & Tile Care',
        'category_ta': 'கழிவறை & டைல்ஸ் சுத்தம்',
        'description_en': (
            'Strong cleaning acid for removing stubborn hard-water stains, yellow marks, '
            'and mineral deposits from bathrooms and tiles.'
        ),
        'description_ta': (
            'கழிவறை மற்றும் டைல்ஸ்களில் உள்ள கடின உப்பு கறை மற்றும் மஞ்சள் கறைகளை '
            'உடனே நீக்கும் ஆசிட்.'
        ),
        'usage_en': 'Pour gently on stains, wait 5 minutes, scrub with brush, and flush with plenty of water.',
        'usage_ta': 'கறை உள்ள இடத்தில் ஊற்றி 5 நிமிடம் கழித்து பிரஷ் கொண்டு தேய்த்து அதிக தண்ணீரில் கழுவவும்.',
        'safety_note_en': 'WARNING: Wear gloves/slippers. NEVER mix with bleaching powder or bleaching water!',
        'safety_note_ta': 'எச்சரிக்கை: கையுறை அணியவும். பிளீச்சிங் பவுடர் அல்லது பிளீச்சிங் வாட்டருடன் ஒருபோதும் கலக்காதீர்கள்!',
        'image': '/images/chem-acid.svg',
        'stock_status': 'in_stock',
        'delivery_days_in_stock': '1–2 days',
        'delivery_days_low_stock': '3–4 days',
        'is_featured': True,
        'variants': [
            {
                'id': 'acid-1l',
                'labelEn': '1 Litre',
                'labelTa': '1 லிட்டர்',
                'volumeMl': 1000,
                'price': 60,
                'stockCount': 30,
            }
        ],
    },
    {
        'id': 'chem-bleaching-powder',
        'name_en': 'Bleaching Powder',
        'name_ta': 'பிளீச்சிங் பவுடர்',
        'category_en': 'Bleaching & Sanitizing',
        'category_ta': 'பிளீச்சிங் & கிருமி நீக்கி',
        'description_en': (
            'Fresh high-strength bleaching powder (0.5 kg packet) for drains, outdoor sanitizing, '
            'water sumps, and moss removal.'
        ),
        'description_ta': (
            'கழிவுநீர் கால்வாய், தண்ணீர் தொட்டி, பாத்ரூம் மற்றும் பாசி நீக்கத்திற்கு ஏற்ற '
            '0.5 கிலோ பிளீச்சிங் பவுடர் பாக்கெட்.'
        ),
        'usage_en': 'Dissolve 1–2 spoons in a bucket of water for outdoor and drain sanitizing.',
        'usage_ta': 'ஒரு வாளி தண்ணீரில் 1–2 ஸ்பூன் கலந்து கால்வாய் மற்றும் வெளிப்புறம் சுத்தப்படுத்தவும்.',
        'safety_note_en': 'Store airtight in a dry place. NEVER mix with cleaning acid.',
        'safety_note_ta': 'காற்று புகாதவாறு உலர்ந்த இடத்தில் வைக்கவும். ஆசிட் உடன் கலக்க வேண்டாம்.',
        'image': '/images/chem-bleaching.svg',
        'stock_status': 'in_stock',
        'delivery_days_in_stock': '1–2 days',
        'delivery_days_low_stock': '3–4 days',
        'is_featured': True,
        'variants': [
            {
                'id': 'blch-pwd-500g',
                'labelEn': '1 Packet (0.5 kg)',
                'labelTa': '1 பாக்கெட் (0.5 கிலோ)',
                'volumeMl': 500,
                'price': 30,
                'stockCount': 45,
            }
        ],
    },
    {
        'id': 'chem-bleaching-water',
        'name_en': 'Bleaching Water',
        'name_ta': 'பிளீச்சிங் வாட்டர்',
        'category_en': 'Bleaching & Sanitizing',
        'category_ta': 'பிளீச்சிங் & கிருமி நீக்கி',
        'description_en': (
            'Liquid bleaching water (1 Litre) for brightening white clothes, bathroom disinfection, '
            'and deep stain removal.'
        ),
        'description_ta': (
            'வெள்ளைத் துணிகளை வெண்மையாக்கவும், பாத்ரூம் கிருமி நீக்கம் மற்றும் '
            'கறை நீக்கத்திற்கும் பயன்படும் பிளீச்சிங் வாட்டர்.'
        ),
        'usage_en': 'Dilute 25ml–40ml in half a bucket of water for soaking whites or bathroom sanitizing.',
        'usage_ta': 'அரை வாளி தண்ணீரில் 25–40 மி.லி கலந்து வெள்ளைத் துணி ஊறவைக்க அல்லது பாத்ரூம் சுத்தம் செய்ய பயன்படுத்தவும்.',
        'safety_note_en': 'Do not use on colored clothes. NEVER mix with cleaning acid.',
        'safety_note_ta': 'வண்ணத் துணிகளில் ஊற்ற வேண்டாம். ஆசிட் உடன் ஒருபோதும் கலக்க வேண்டாம்.',
        'image': '/images/chem-bleaching-water.svg',
        'stock_status': 'in_stock',
        'delivery_days_in_stock': '1–2 days',
        'delivery_days_low_stock': '3–4 days',
        'is_featured': True,
        'variants': [
            {
                'id': 'blch-wat-1l',
                'labelEn': '1 Litre',
                'labelTa': '1 லிட்டர்',
                'volumeMl': 1000,
                'price': 50,
                'stockCount': 30,
            }
        ],
    },
]

SEED_RATINGS = [
    ('chem-phenoil', 'Karthik S.', 5),
    ('chem-phenoil', 'Meena R.', 5),
    ('chem-soap-oil', 'Priya V.', 5),
    ('chem-soap-oil', 'Aravind M.', 4),
    ('chem-acid', 'Lakshmi N.', 5),
    ('chem-bleaching-powder', 'Murugan D.', 5),
    ('chem-bleaching-water', 'Divya K.', 5),
]


def ensure_seeded() -> None:
    """Populate initial store settings, products, and ratings if empty."""
    if not StoreSettings.objects.filter(id=1).exists():
        StoreSettings.objects.create(
            id=1,
            brand_name_en='Attur Home Care Chemicals',
            brand_name_ta='ஆத்தூர் ஹோம் கேர் கெமிக்கல்ஸ்',
            whatsapp_number='919876543210',
            pickup_address_en=(
                'Home-Based Supply (Update your Door No & Street in Owner Panel), '
                'Near Attur Bus Stand, Attur, Salem - 636102'
            ),
            pickup_address_ta=(
                'வீட்டிலிருந்தே விற்பனை (உரிமையாளர் பகுதியில் வீட்டு எண் & தெருவை மாற்றவும்), '
                'ஆத்தூர் பேருந்து நிலையம் அருகில், ஆத்தூர், சேலம் - 636102'
            ),
            no_shop_notice_en=(
                'We do not have a separate retail shop. Customers can come directly to our home location '
                'in Attur to buy, or order for delivery to Attur Bus Stand, Rasipuram Kootroad & other places in Attur.'
            ),
            no_shop_notice_ta=(
                'எங்களுக்கு தனி கடை கிடையாது. வாடிக்கையாளர்கள் ஆத்தூரில் உள்ள எங்கள் வீட்டு முகவரிக்கு '
                'நேரில் வந்து வாங்கலாம், அல்லது ஆத்தூர் பேருந்து நிலையம், ராசிபுரம் கூட்ரோடு மற்றும் '
                'ஆத்தூர் பகுதிகளுக்கு டெலிவரி ஆர்டர் செய்யலாம்.'
            ),
            map_query='Attur Bus Stand, Salem, Tamil Nadu 636102',
            delivery_zones=DEFAULT_DELIVERY_ZONES,
            admin_pin='1234',
        )

    if Product.objects.count() == 0:
        for item in SEED_PRODUCTS:
            Product.objects.create(**item)
        for product_id, customer_name, rating in SEED_RATINGS:
            ProductRating.objects.create(
                product_id=product_id,
                customer_name=customer_name,
                rating=rating,
            )


def get_store_settings_dict(include_pin: bool = False) -> dict:
    """Return store settings dictionary, seeding defaults if needed."""
    ensure_seeded()
    settings_obj = StoreSettings.objects.get(id=1)
    return settings_obj.to_dict(include_pin=include_pin)


def get_all_products_with_ratings() -> list[dict]:
    """Return serialized products annotated with average rating and count."""
    ensure_seeded()
    products = Product.objects.all()
    rating_rows = ProductRating.objects.values('product_id').annotate(
        avg_rating=Avg('rating'),
        rating_count=Count('id'),
    )
    rating_map = {
        row['product_id']: (round(float(row['avg_rating']), 1), int(row['rating_count']))
        for row in rating_rows
    }
    return [
        p.to_dict(*rating_map.get(p.id, (4.8, 0)))
        for p in products
    ]
