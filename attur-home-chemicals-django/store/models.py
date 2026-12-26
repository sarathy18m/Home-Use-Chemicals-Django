import uuid
from django.db import models
from django.utils import timezone


class StoreSettings(models.Model):
    """Singleton store configuration, delivery zones, and owner PIN."""

    id = models.IntegerField(primary_key=True, default=1)
    brand_name_en = models.CharField(max_length=160)
    brand_name_ta = models.CharField(max_length=160)
    whatsapp_number = models.CharField(max_length=32)
    pickup_address_en = models.TextField()
    pickup_address_ta = models.TextField()
    no_shop_notice_en = models.TextField()
    no_shop_notice_ta = models.TextField()
    map_query = models.CharField(max_length=255)
    delivery_zones = models.JSONField(default=list)
    admin_pin = models.CharField(max_length=64, default='1234')

    class Meta:
        verbose_name = 'Store Settings'
        verbose_name_plural = 'Store Settings'

    def __str__(self) -> str:
        return self.brand_name_en

    def to_dict(self, include_pin: bool = False) -> dict:
        data = {
            'brandNameEn': self.brand_name_en,
            'brandNameTa': self.brand_name_ta,
            'whatsappNumber': self.whatsapp_number,
            'pickupAddressEn': self.pickup_address_en,
            'pickupAddressTa': self.pickup_address_ta,
            'noShopNoticeEn': self.no_shop_notice_en,
            'noShopNoticeTa': self.no_shop_notice_ta,
            'mapQuery': self.map_query,
            'deliveryZones': self.delivery_zones,
        }
        if include_pin:
            data['adminPin'] = self.admin_pin
        return data


class Product(models.Model):
    """Chemical product with bilingual fields, stock status, and pack variants."""

    STOCK_CHOICES = [
        ('in_stock', 'In Stock'),
        ('low_stock', 'Limited Stock'),
        ('out_of_stock', 'Out of Stock'),
    ]

    id = models.CharField(max_length=64, primary_key=True)
    name_en = models.CharField(max_length=160)
    name_ta = models.CharField(max_length=160)
    category_en = models.CharField(max_length=120)
    category_ta = models.CharField(max_length=120)
    description_en = models.TextField(blank=True, default='')
    description_ta = models.TextField(blank=True, default='')
    usage_en = models.TextField(blank=True, default='')
    usage_ta = models.TextField(blank=True, default='')
    safety_note_en = models.TextField(blank=True, default='')
    safety_note_ta = models.TextField(blank=True, default='')
    image = models.CharField(max_length=255, default='/images/chem-phenoil.svg')
    stock_status = models.CharField(max_length=20, choices=STOCK_CHOICES, default='in_stock')
    delivery_days_in_stock = models.CharField(max_length=80, default='1–2 days')
    delivery_days_low_stock = models.CharField(max_length=80, default='3–4 days')
    variants = models.JSONField(default=list)
    is_featured = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-is_featured', 'created_at']

    def __str__(self) -> str:
        return f'{self.name_en} ({self.stock_status})'

    def to_dict(self, avg_rating: float = 4.8, rating_count: int = 0) -> dict:
        return {
            'id': self.id,
            'nameEn': self.name_en,
            'nameTa': self.name_ta,
            'categoryEn': self.category_en,
            'categoryTa': self.category_ta,
            'descriptionEn': self.description_en,
            'descriptionTa': self.description_ta,
            'usageEn': self.usage_en,
            'usageTa': self.usage_ta,
            'safetyNoteEn': self.safety_note_en,
            'safetyNoteTa': self.safety_note_ta,
            'image': self.image,
            'stockStatus': self.stock_status,
            'deliveryDaysInStock': self.delivery_days_in_stock,
            'deliveryDaysLowStock': self.delivery_days_low_stock,
            'variants': self.variants,
            'isFeatured': self.is_featured,
            'averageRating': avg_rating,
            'ratingCount': rating_count,
            'createdAt': self.created_at.isoformat(),
            'updatedAt': self.updated_at.isoformat(),
        }


class ProductRating(models.Model):
    """Public customer star rating for a product."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name='ratings')
    customer_name = models.CharField(max_length=80, default='Verified Customer')
    rating = models.IntegerField()
    created_at = models.DateTimeField(default=timezone.now)

    def __str__(self) -> str:
        return f'{self.product_id}: {self.rating}★'


class PrivateFeedback(models.Model):
    """Private feedback message visible only to the owner."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    customer_name = models.CharField(max_length=80)
    phone = models.CharField(max_length=32, blank=True, default='')
    product_id = models.CharField(max_length=64, null=True, blank=True)
    rating = models.IntegerField(null=True, blank=True)
    message = models.TextField()
    is_read = models.BooleanField(default=False)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ['-created_at']

    def __str__(self) -> str:
        return f'{self.customer_name} ({self.created_at:%Y-%m-%d})'

    def to_dict(self) -> dict:
        return {
            'id': str(self.id),
            'customerName': self.customer_name,
            'phone': self.phone,
            'productId': self.product_id,
            'rating': self.rating,
            'message': self.message,
            'isRead': self.is_read,
            'createdAt': self.created_at.isoformat(),
        }


class CustomerUser(models.Model):
    """Customer account using mobile phone login and token-based session tracking."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    name = models.CharField(max_length=80)
    phone = models.CharField(max_length=24, unique=True)
    password_hash = models.CharField(max_length=255)
    is_logged_in = models.BooleanField(default=True)
    session_token = models.CharField(max_length=128, null=True, blank=True, db_index=True)
    last_login_at = models.DateTimeField(default=timezone.now)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ['-is_logged_in', '-last_login_at']

    def __str__(self) -> str:
        return f'{self.name} ({self.phone})'

    def to_dict(self) -> dict:
        return {
            'id': str(self.id),
            'name': self.name,
            'phone': self.phone,
            'isLoggedIn': self.is_logged_in,
            'lastLoginAt': self.last_login_at.isoformat(),
            'createdAt': self.created_at.isoformat(),
        }


class Order(models.Model):
    """Customer order with stock-based ETA and generated WhatsApp summary link."""

    STATUS_CHOICES = [
        ('new', 'New'),
        ('confirmed', 'Confirmed'),
        ('delivered', 'Delivered'),
    ]

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order_code = models.CharField(max_length=32)
    user = models.ForeignKey(CustomerUser, null=True, blank=True, on_delete=models.SET_NULL, related_name='orders')
    customer_name = models.CharField(max_length=120)
    customer_phone = models.CharField(max_length=32)
    delivery_zone_id = models.CharField(max_length=64)
    delivery_zone_label = models.CharField(max_length=200)
    customer_address = models.TextField(blank=True, default='')
    notes = models.TextField(blank=True, default='')
    items = models.JSONField(default=list)
    subtotal = models.IntegerField()
    delivery_fee = models.IntegerField()
    total_amount = models.IntegerField()
    stock_decision = models.CharField(max_length=40)
    estimated_delivery_en = models.CharField(max_length=200)
    estimated_delivery_ta = models.CharField(max_length=200)
    whatsapp_url = models.TextField()
    status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='new')
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        ordering = ['-created_at']

    def __str__(self) -> str:
        return f'{self.order_code} — {self.customer_name}'

    def to_dict(self) -> dict:
        return {
            'id': str(self.id),
            'orderCode': self.order_code,
            'customerName': self.customer_name,
            'customerPhone': self.customer_phone,
            'deliveryZoneId': self.delivery_zone_id,
            'deliveryZoneLabel': self.delivery_zone_label,
            'customerAddress': self.customer_address,
            'notes': self.notes,
            'items': self.items,
            'subtotal': self.subtotal,
            'deliveryFee': self.delivery_fee,
            'totalAmount': self.total_amount,
            'stockDecision': self.stock_decision,
            'estimatedDeliveryEn': self.estimated_delivery_en,
            'estimatedDeliveryTa': self.estimated_delivery_ta,
            'whatsappUrl': self.whatsapp_url,
            'status': self.status,
            'createdAt': self.created_at.isoformat(),
        }
