import hmac
import json
import random
import re
import secrets
import uuid
from pathlib import Path
from urllib.parse import quote

from django.contrib.auth.hashers import check_password, make_password
from django.db import transaction
from django.db.models import Q
from django.http import FileResponse, Http404, JsonResponse
from django.shortcuts import render
from django.utils import timezone
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from .models import CustomerUser, Order, PrivateFeedback, Product, ProductRating, StoreSettings
from .seed import ensure_seeded, get_all_products_with_ratings, get_store_settings_dict

IMAGES_DIR = Path(__file__).resolve().parent / 'static' / 'store' / 'images'


def _json_body(request) -> dict:
    try:
        return json.loads(request.body.decode('utf-8') or '{}')
    except (ValueError, UnicodeDecodeError):
        return {}


def _clean_phone(raw: str) -> str:
    return re.sub(r'[^\d+]', '', str(raw or ''))[:20]


def _get_session_user(request):
    token = str(request.headers.get('X-Session-Token') or '').strip()
    if not token:
        return None
    return CustomerUser.objects.filter(session_token=token, is_logged_in=True).first()


def _is_valid_admin(request) -> bool:
    ensure_seeded()
    provided_pin = str(request.headers.get('X-Admin-Pin') or '')
    settings_obj = StoreSettings.objects.get(id=1)
    return bool(provided_pin) and hmac.compare_digest(provided_pin, settings_obj.admin_pin)


def _unauthorized_admin():
    return JsonResponse({'error': 'Invalid admin PIN'}, status=401)


def index(request):
    """Serve the main bilingual storefront & customer login gate."""
    ensure_seeded()
    return render(request, 'store/index.html')


def serve_product_image(request, filename: str):
    """Serve product SVG icons at /images/<filename> to match product records."""
    safe_name = Path(filename).name
    target = IMAGES_DIR / safe_name
    if not target.is_file():
        raise Http404('Image not found')
    content_type = 'image/svg+xml' if safe_name.endswith('.svg') else 'application/octet-stream'
    return FileResponse(open(target, 'rb'), content_type=content_type)


# ================= CUSTOMER AUTH ROUTES =================


@csrf_exempt
@require_POST
def auth_register(request):
    body = _json_body(request)
    name = str(body.get('name') or '').strip()[:80]
    phone = _clean_phone(body.get('phone'))
    password = str(body.get('password') or '')

    if not name or len(phone) < 10 or len(password) < 4:
        return JsonResponse(
            {
                'error': (
                    'Please enter your full name, valid 10-digit mobile number, '
                    'and password (min 4 characters).'
                )
            },
            status=400,
        )

    if CustomerUser.objects.filter(phone=phone).exists():
        return JsonResponse(
            {'error': 'This mobile number is already registered. Please Login instead.'},
            status=409,
        )

    session_token = secrets.token_hex(24)
    now = timezone.now()
    user = CustomerUser.objects.create(
        name=name,
        phone=phone,
        password_hash=make_password(password),
        is_logged_in=True,
        session_token=session_token,
        last_login_at=now,
        created_at=now,
    )

    return JsonResponse({'sessionToken': session_token, 'user': user.to_dict()}, status=201)


@csrf_exempt
@require_POST
def auth_login(request):
    body = _json_body(request)
    phone = _clean_phone(body.get('phone'))
    password = str(body.get('password') or '')

    if not phone or not password:
        return JsonResponse({'error': 'Mobile number and password are required.'}, status=400)

    user = CustomerUser.objects.filter(phone=phone).first()
    if not user or not check_password(password, user.password_hash):
        return JsonResponse({'error': 'Invalid mobile number or password.'}, status=401)

    session_token = secrets.token_hex(24)
    user.is_logged_in = True
    user.session_token = session_token
    user.last_login_at = timezone.now()
    user.save(update_fields=['is_logged_in', 'session_token', 'last_login_at'])

    return JsonResponse({'sessionToken': session_token, 'user': user.to_dict()})


@csrf_exempt
@require_POST
def auth_logout(request):
    body = _json_body(request)
    token = str(request.headers.get('X-Session-Token') or body.get('sessionToken') or '').strip()
    if token:
        CustomerUser.objects.filter(session_token=token).update(
            is_logged_in=False,
            session_token=None,
        )
    return JsonResponse({'ok': True})


@require_GET
def auth_me(request):
    token = str(request.headers.get('X-Session-Token') or '').strip()
    if not token:
        return JsonResponse({'error': 'Not logged in'}, status=401)
    user = CustomerUser.objects.filter(session_token=token, is_logged_in=True).first()
    if not user:
        return JsonResponse({'error': 'Session expired'}, status=401)
    return JsonResponse({'user': user.to_dict()})


# ================= PUBLIC STORE & CATALOG ROUTES =================


@require_GET
def store_settings_public(request):
    return JsonResponse(get_store_settings_dict(include_pin=False))


@require_GET
def product_list(request):
    return JsonResponse(get_all_products_with_ratings(), safe=False)


@csrf_exempt
@require_POST
def product_rate(request, product_id: str):
    body = _json_body(request)
    try:
        rating = int(body.get('rating'))
    except (TypeError, ValueError):
        rating = 0
    customer_name = str(body.get('customerName') or 'Verified Customer').strip()[:60] or 'Customer'

    if rating < 1 or rating > 5:
        return JsonResponse({'error': 'Rating must be between 1 and 5'}, status=400)

    product = Product.objects.filter(id=product_id).first()
    if not product:
        return JsonResponse({'error': 'Product not found'}, status=404)

    ProductRating.objects.create(
        product=product,
        customer_name=customer_name,
        rating=rating,
    )

    updated = next((p for p in get_all_products_with_ratings() if p['id'] == product_id), None)
    return JsonResponse(updated)


@csrf_exempt
@require_POST
def submit_feedback(request):
    body = _json_body(request)
    customer_name = str(body.get('customerName') or '').strip()[:80]
    phone = str(body.get('phone') or '').strip()[:30]
    product_id = str(body.get('productId')).strip() if body.get('productId') else None
    raw_rating = body.get('rating')
    try:
        rating = int(raw_rating) if raw_rating else None
    except (TypeError, ValueError):
        rating = None
    message = str(body.get('message') or '').strip()[:1000]

    if not customer_name or not message:
        return JsonResponse({'error': 'Name and feedback message are required'}, status=400)

    PrivateFeedback.objects.create(
        customer_name=customer_name,
        phone=phone,
        product_id=product_id,
        rating=rating,
        message=message,
        is_read=False,
    )

    if product_id and rating and 1 <= rating <= 5:
        product = Product.objects.filter(id=product_id).first()
        if product:
            ProductRating.objects.create(
                product=product,
                customer_name=customer_name,
                rating=rating,
            )

    return JsonResponse(
        {
            'ok': True,
            'messageEn': 'Your private feedback has been sent directly to the owner.',
            'messageTa': 'உங்கள் தனிப்பட்ட கருத்து உரிமையாளருக்கு மட்டுமே அனுப்பப்பட்டது.',
        },
        status=201,
    )


@csrf_exempt
@require_POST
def place_order(request):
    body = _json_body(request)
    session_user = _get_session_user(request)
    customer_name = str(body.get('customerName') or '').strip()
    customer_phone = str(body.get('customerPhone') or '').strip()
    delivery_zone_id = str(body.get('deliveryZoneId') or '').strip()
    customer_address = str(body.get('customerAddress') or '').strip()
    notes = str(body.get('notes') or '').strip()
    requested_items = body.get('items') if isinstance(body.get('items'), list) else []

    if not customer_name or not customer_phone or not delivery_zone_id or len(requested_items) == 0:
        return JsonResponse(
            {'error': 'Customer name, phone, delivery zone, and items are required.'},
            status=400,
        )

    settings_dict = get_store_settings_dict(include_pin=False)
    zone = next((z for z in settings_dict['deliveryZones'] if z['id'] == delivery_zone_id), None)
    if not zone:
        return JsonResponse({'error': 'Selected delivery zone is not supported.'}, status=400)

    with transaction.atomic():
        products_qs = Product.objects.select_for_update().all()
        product_map = {p.id: p for p in products_qs}

        subtotal = 0
        requires_batch_prep = False
        verified_items = []

        for req_item in requested_items:
            prod_id = req_item.get('productId')
            variant_id = req_item.get('variantId')
            try:
                qty = max(1, min(99, int(req_item.get('quantity') or 1)))
            except (TypeError, ValueError):
                qty = 1

            prod = product_map.get(prod_id)
            if not prod:
                return JsonResponse({'error': f'Product {prod_id} not found.'}, status=400)

            variant = next((v for v in prod.variants if v.get('id') == variant_id), None)
            if not variant:
                return JsonResponse({'error': f'Pack size {variant_id} not found.'}, status=400)

            stock_count = int(variant.get('stockCount', 0))
            if prod.stock_status == 'out_of_stock' or stock_count <= 0:
                return JsonResponse(
                    {'error': f"{prod.name_en} ({variant['labelEn']}) is currently out of stock."},
                    status=400,
                )

            if prod.stock_status == 'low_stock' or qty > stock_count:
                requires_batch_prep = True

            unit_price = int(variant['price'])
            line_total = unit_price * qty
            subtotal += line_total

            verified_items.append(
                {
                    'productId': prod.id,
                    'nameEn': prod.name_en,
                    'nameTa': prod.name_ta,
                    'variantId': variant['id'],
                    'labelEn': variant['labelEn'],
                    'labelTa': variant['labelTa'],
                    'unitPrice': unit_price,
                    'quantity': qty,
                    'lineTotal': line_total,
                }
            )

        # Deduct stock counts
        for item in verified_items:
            prod = product_map[item['productId']]
            updated_variants = []
            for v in prod.variants:
                if v['id'] == item['variantId']:
                    next_v = dict(v)
                    next_v['stockCount'] = max(0, int(v.get('stockCount', 0)) - item['quantity'])
                    updated_variants.append(next_v)
                else:
                    updated_variants.append(v)

            total_stock = sum(int(v.get('stockCount', 0)) for v in updated_variants)
            if total_stock == 0:
                next_status = 'out_of_stock'
            elif total_stock <= 8:
                next_status = 'low_stock'
            else:
                next_status = prod.stock_status

            prod.variants = updated_variants
            prod.stock_status = next_status
            prod.save(update_fields=['variants', 'stock_status', 'updated_at'])

        delivery_fee = int(zone['fee'])
        total_amount = subtotal + delivery_fee
        stock_decision = 'batch_preparation' if requires_batch_prep else 'ready_dispatch'
        estimated_delivery_en = zone['etaLowStockEn'] if requires_batch_prep else zone['etaInStockEn']
        estimated_delivery_ta = zone['etaLowStockTa'] if requires_batch_prep else zone['etaInStockTa']

        order_code = f'ATH-{random.randint(1000, 9999)}'
        clean_wa = re.sub(r'[^\d]', '', settings_dict['whatsappNumber'])

        lines = [
            f"*NEW ORDER — {settings_dict['brandNameEn']}*",
            f'Order ID: {order_code}',
            f'Customer: {customer_name}',
            f'Phone: {customer_phone}',
            f"Delivery/Pickup: {zone['nameEn']}",
        ]
        if customer_address:
            lines.append(f'Address/Landmark: {customer_address}')
        lines.extend(['', '*Items:*'])
        for i in verified_items:
            lines.append(f"• {i['nameEn']} ({i['labelEn']}) x {i['quantity']} = ₹{i['lineTotal']}")
        lines.extend(
            [
                '',
                f'Subtotal: ₹{subtotal}',
                f"Delivery Fee: {'FREE (Home Pickup)' if delivery_fee == 0 else f'₹{delivery_fee}'}",
                f'*Total Amount: ₹{total_amount}*',
                f'Stock ETA: {estimated_delivery_en}',
            ]
        )
        if notes:
            lines.append(f'Note: {notes}')

        whatsapp_url = f"https://wa.me/{clean_wa}?text={quote('\n'.join(lines))}"
        now = timezone.now()

        order = Order.objects.create(
            order_code=order_code,
            user=session_user,
            customer_name=customer_name,
            customer_phone=customer_phone,
            delivery_zone_id=zone['id'],
            delivery_zone_label=zone['nameEn'],
            customer_address=customer_address,
            notes=notes,
            items=verified_items,
            subtotal=subtotal,
            delivery_fee=delivery_fee,
            total_amount=total_amount,
            stock_decision=stock_decision,
            estimated_delivery_en=estimated_delivery_en,
            estimated_delivery_ta=estimated_delivery_ta,
            whatsapp_url=whatsapp_url,
            status='new',
            created_at=now,
        )

    return JsonResponse(
        {
            'orderCode': order.order_code,
            'customerName': order.customer_name,
            'deliveryZone': zone,
            'items': verified_items,
            'subtotal': subtotal,
            'deliveryFee': delivery_fee,
            'totalAmount': total_amount,
            'stockDecision': stock_decision,
            'estimatedDeliveryEn': estimated_delivery_en,
            'estimatedDeliveryTa': estimated_delivery_ta,
            'whatsappUrl': whatsapp_url,
            'createdAt': now.isoformat(),
        },
        status=201,
    )


@require_GET
def my_orders(request):
    token = str(request.headers.get('X-Session-Token') or '').strip()
    if not token:
        return JsonResponse({'error': 'Login required'}, status=401)
    user = CustomerUser.objects.filter(session_token=token, is_logged_in=True).first()
    if not user:
        return JsonResponse({'error': 'Session expired'}, status=401)

    orders = Order.objects.filter(Q(user=user) | Q(customer_phone=user.phone))[:30]
    return JsonResponse([o.to_dict() for o in orders], safe=False)


# ================= OWNER ADMIN ROUTES =================


@csrf_exempt
@require_POST
def admin_verify(request):
    ensure_seeded()
    body = _json_body(request)
    pin = str(body.get('pin') or '')
    settings_obj = StoreSettings.objects.get(id=1)
    if not pin or not hmac.compare_digest(pin, settings_obj.admin_pin):
        return JsonResponse({'error': 'Incorrect PIN'}, status=401)
    return JsonResponse({'ok': True})


@csrf_exempt
@require_http_methods(['GET', 'PUT'])
def admin_settings(request):
    if not _is_valid_admin(request):
        return _unauthorized_admin()

    settings_obj = StoreSettings.objects.get(id=1)
    if request.method == 'GET':
        return JsonResponse(settings_obj.to_dict(include_pin=False))

    b = _json_body(request)
    settings_obj.brand_name_en = str(b.get('brandNameEn') or settings_obj.brand_name_en)
    settings_obj.brand_name_ta = str(b.get('brandNameTa') or settings_obj.brand_name_ta)
    settings_obj.whatsapp_number = str(b.get('whatsappNumber') or settings_obj.whatsapp_number)
    settings_obj.pickup_address_en = str(b.get('pickupAddressEn') or settings_obj.pickup_address_en)
    settings_obj.pickup_address_ta = str(b.get('pickupAddressTa') or settings_obj.pickup_address_ta)
    settings_obj.no_shop_notice_en = str(b.get('noShopNoticeEn') or settings_obj.no_shop_notice_en)
    settings_obj.no_shop_notice_ta = str(b.get('noShopNoticeTa') or settings_obj.no_shop_notice_ta)
    settings_obj.map_query = str(b.get('mapQuery') or settings_obj.map_query)
    if isinstance(b.get('deliveryZones'), list):
        settings_obj.delivery_zones = b['deliveryZones']

    new_pin = str(b.get('newPin') or '').strip()
    if len(new_pin) >= 4:
        settings_obj.admin_pin = new_pin

    settings_obj.save()
    return JsonResponse(settings_obj.to_dict(include_pin=False))


@csrf_exempt
@require_POST
def admin_create_product(request):
    if not _is_valid_admin(request):
        return _unauthorized_admin()

    b = _json_body(request)
    variants = b.get('variants')
    if not b.get('nameEn') or not isinstance(variants, list) or len(variants) == 0:
        return JsonResponse(
            {'error': 'Product name and at least one pack size variant are required.'},
            status=400,
        )

    prod_id = f'chem-{uuid.uuid4().hex[:8]}'
    stock_status = b.get('stockStatus')
    if stock_status not in ('in_stock', 'low_stock', 'out_of_stock'):
        stock_status = 'in_stock'

    Product.objects.create(
        id=prod_id,
        name_en=str(b['nameEn']),
        name_ta=str(b.get('nameTa') or b['nameEn']),
        category_en=str(b.get('categoryEn') or 'Home Chemicals'),
        category_ta=str(b.get('categoryTa') or 'வீட்டு உபயோக கெமிக்கல்'),
        description_en=str(b.get('descriptionEn') or ''),
        description_ta=str(b.get('descriptionTa') or b.get('descriptionEn') or ''),
        usage_en=str(b.get('usageEn') or ''),
        usage_ta=str(b.get('usageTa') or b.get('usageEn') or ''),
        safety_note_en=str(b.get('safetyNoteEn') or 'Keep out of reach of children.'),
        safety_note_ta=str(b.get('safetyNoteTa') or 'குழந்தைகள் கைக்கு எட்டாத இடத்தில் வைக்கவும்.'),
        image=str(b.get('image') or '/images/chem-phenoil.svg'),
        stock_status=stock_status,
        delivery_days_in_stock=str(b.get('deliveryDaysInStock') or '1–2 days'),
        delivery_days_low_stock=str(b.get('deliveryDaysLowStock') or '3–4 days'),
        variants=variants,
        is_featured=bool(b.get('isFeatured')),
    )

    created = next((p for p in get_all_products_with_ratings() if p['id'] == prod_id), None)
    return JsonResponse(created, status=201)


@csrf_exempt
@require_http_methods(['PUT', 'DELETE'])
def admin_product_detail(request, product_id: str):
    if not _is_valid_admin(request):
        return _unauthorized_admin()

    product = Product.objects.filter(id=product_id).first()
    if request.method == 'DELETE':
        if product:
            product.delete()
        return JsonResponse({'ok': True})

    if not product:
        return JsonResponse({'error': 'Product not found'}, status=404)

    b = _json_body(request)
    product.name_en = str(b.get('nameEn') if b.get('nameEn') is not None else product.name_en)
    product.name_ta = str(b.get('nameTa') if b.get('nameTa') is not None else product.name_ta)
    product.category_en = str(b.get('categoryEn') if b.get('categoryEn') is not None else product.category_en)
    product.category_ta = str(b.get('categoryTa') if b.get('categoryTa') is not None else product.category_ta)
    product.description_en = str(b.get('descriptionEn') if b.get('descriptionEn') is not None else product.description_en)
    product.description_ta = str(b.get('descriptionTa') if b.get('descriptionTa') is not None else product.description_ta)
    product.usage_en = str(b.get('usageEn') if b.get('usageEn') is not None else product.usage_en)
    product.usage_ta = str(b.get('usageTa') if b.get('usageTa') is not None else product.usage_ta)
    product.safety_note_en = str(b.get('safetyNoteEn') if b.get('safetyNoteEn') is not None else product.safety_note_en)
    product.safety_note_ta = str(b.get('safetyNoteTa') if b.get('safetyNoteTa') is not None else product.safety_note_ta)
    product.image = str(b.get('image') if b.get('image') is not None else product.image)
    if b.get('stockStatus') in ('in_stock', 'low_stock', 'out_of_stock'):
        product.stock_status = b['stockStatus']
    product.delivery_days_in_stock = str(
        b.get('deliveryDaysInStock') if b.get('deliveryDaysInStock') is not None else product.delivery_days_in_stock
    )
    product.delivery_days_low_stock = str(
        b.get('deliveryDaysLowStock') if b.get('deliveryDaysLowStock') is not None else product.delivery_days_low_stock
    )
    if isinstance(b.get('variants'), list):
        product.variants = b['variants']
    if 'isFeatured' in b:
        product.is_featured = bool(b['isFeatured'])

    product.save()
    updated = next((p for p in get_all_products_with_ratings() if p['id'] == product_id), None)
    return JsonResponse(updated)


@require_GET
def admin_feedback_list(request):
    if not _is_valid_admin(request):
        return _unauthorized_admin()
    rows = PrivateFeedback.objects.all()
    return JsonResponse([f.to_dict() for f in rows], safe=False)


@csrf_exempt
@require_http_methods(['PATCH'])
def admin_feedback_mark_read(request, feedback_id: str):
    if not _is_valid_admin(request):
        return _unauthorized_admin()
    PrivateFeedback.objects.filter(id=feedback_id).update(is_read=True)
    return JsonResponse({'ok': True})


@csrf_exempt
@require_http_methods(['DELETE'])
def admin_feedback_delete(request, feedback_id: str):
    if not _is_valid_admin(request):
        return _unauthorized_admin()
    PrivateFeedback.objects.filter(id=feedback_id).delete()
    return JsonResponse({'ok': True})


@require_GET
def admin_orders_list(request):
    if not _is_valid_admin(request):
        return _unauthorized_admin()
    orders = Order.objects.all()[:50]
    return JsonResponse([o.to_dict() for o in orders], safe=False)


@csrf_exempt
@require_http_methods(['PATCH'])
def admin_order_status(request, order_id: str):
    if not _is_valid_admin(request):
        return _unauthorized_admin()
    body = _json_body(request)
    status = str(body.get('status') or 'confirmed')
    if status not in ('new', 'confirmed', 'delivered'):
        return JsonResponse({'error': 'Invalid status'}, status=400)
    Order.objects.filter(id=order_id).update(status=status)
    return JsonResponse({'ok': True})


@csrf_exempt
@require_http_methods(['DELETE'])
def admin_order_delete(request, order_id: str):
    if not _is_valid_admin(request):
        return _unauthorized_admin()
    Order.objects.filter(id=order_id).delete()
    return JsonResponse({'ok': True})


@require_GET
def admin_users_list(request):
    if not _is_valid_admin(request):
        return _unauthorized_admin()
    users = [u.to_dict() for u in CustomerUser.objects.all()]
    logged_in_users = [u for u in users if u['isLoggedIn']]
    return JsonResponse(
        {
            'loggedInCount': len(logged_in_users),
            'totalCount': len(users),
            'loggedInUsers': logged_in_users,
            'allUsers': users,
        }
    )


@csrf_exempt
@require_POST
def admin_user_force_logout(request, user_id: str):
    if not _is_valid_admin(request):
        return _unauthorized_admin()
    CustomerUser.objects.filter(id=user_id).update(is_logged_in=False, session_token=None)
    return JsonResponse({'ok': True})


@csrf_exempt
@require_http_methods(['DELETE'])
def admin_user_delete(request, user_id: str):
    if not _is_valid_admin(request):
        return _unauthorized_admin()
    CustomerUser.objects.filter(id=user_id).delete()
    return JsonResponse({'ok': True})
