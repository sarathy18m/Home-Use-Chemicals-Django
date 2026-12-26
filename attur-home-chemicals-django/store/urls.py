from django.urls import path
from . import views

urlpatterns = [
    path('', views.index, name='index'),
    path('images/<path:filename>', views.serve_product_image, name='product_image'),
    # Customer Auth
    path('api/auth/register', views.auth_register, name='auth_register'),
    path('api/auth/login', views.auth_login, name='auth_login'),
    path('api/auth/logout', views.auth_logout, name='auth_logout'),
    path('api/auth/me', views.auth_me, name='auth_me'),
    # Public Store & Orders
    path('api/store', views.store_settings_public, name='store_settings_public'),
    path('api/products', views.product_list, name='product_list'),
    path('api/products/<str:product_id>/rate', views.product_rate, name='product_rate'),
    path('api/feedback', views.submit_feedback, name='submit_feedback'),
    path('api/orders', views.place_order, name='place_order'),
    path('api/orders/mine', views.my_orders, name='my_orders'),
    # Owner Admin Panel APIs
    path('api/admin/verify', views.admin_verify, name='admin_verify'),
    path('api/admin/settings', views.admin_settings, name='admin_settings'),
    path('api/admin/products', views.admin_create_product, name='admin_create_product'),
    path('api/admin/products/<str:product_id>', views.admin_product_detail, name='admin_product_detail'),
    path('api/admin/feedback', views.admin_feedback_list, name='admin_feedback_list'),
    path('api/admin/feedback/<str:feedback_id>/read', views.admin_feedback_mark_read, name='admin_feedback_mark_read'),
    path('api/admin/feedback/<str:feedback_id>', views.admin_feedback_delete, name='admin_feedback_delete'),
    path('api/admin/orders', views.admin_orders_list, name='admin_orders_list'),
    path('api/admin/orders/<str:order_id>/status', views.admin_order_status, name='admin_order_status'),
    path('api/admin/orders/<str:order_id>', views.admin_order_delete, name='admin_order_delete'),
    path('api/admin/users', views.admin_users_list, name='admin_users_list'),
    path('api/admin/users/<str:user_id>/logout', views.admin_user_force_logout, name='admin_user_force_logout'),
    path('api/admin/users/<str:user_id>', views.admin_user_delete, name='admin_user_delete'),
]
