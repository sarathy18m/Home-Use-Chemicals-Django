from django.contrib import admin
from .models import CustomerUser, Order, PrivateFeedback, Product, ProductRating, StoreSettings


@admin.register(StoreSettings)
class StoreSettingsAdmin(admin.ModelAdmin):
    list_display = ('brand_name_en', 'whatsapp_number', 'map_query')


@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ('id', 'name_en', 'name_ta', 'category_en', 'stock_status', 'is_featured')
    list_filter = ('stock_status', 'category_en', 'is_featured')
    search_fields = ('name_en', 'name_ta', 'category_en')


@admin.register(ProductRating)
class ProductRatingAdmin(admin.ModelAdmin):
    list_display = ('product', 'customer_name', 'rating', 'created_at')
    list_filter = ('rating',)


@admin.register(PrivateFeedback)
class PrivateFeedbackAdmin(admin.ModelAdmin):
    list_display = ('customer_name', 'phone', 'product_id', 'rating', 'is_read', 'created_at')
    list_filter = ('is_read', 'rating')


@admin.register(CustomerUser)
class CustomerUserAdmin(admin.ModelAdmin):
    list_display = ('name', 'phone', 'is_logged_in', 'last_login_at', 'created_at')
    list_filter = ('is_logged_in',)
    search_fields = ('name', 'phone')


@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ('order_code', 'customer_name', 'customer_phone', 'delivery_zone_label', 'total_amount', 'status', 'created_at')
    list_filter = ('status', 'stock_decision')
    search_fields = ('order_code', 'customer_name', 'customer_phone')
