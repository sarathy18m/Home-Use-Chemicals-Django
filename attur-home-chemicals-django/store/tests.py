import json
from django.test import TestCase
from store.models import CustomerUser, Order, PrivateFeedback, Product, StoreSettings


class StoreApiTests(TestCase):
    def test_index_and_seed_endpoints(self):
        res = self.client.get('/')
        self.assertEqual(res.status_code, 200)
        self.assertContains(res, 'Attur Home Care Chemicals')

        store_res = self.client.get('/api/store')
        self.assertEqual(store_res.status_code, 200)
        store_data = store_res.json()
        self.assertEqual(store_data['brandNameEn'], 'Attur Home Care Chemicals')
        self.assertNotIn('adminPin', store_data)
        self.assertEqual(len(store_data['deliveryZones']), 4)

        prod_res = self.client.get('/api/products')
        self.assertEqual(prod_res.status_code, 200)
        products = prod_res.json()
        self.assertEqual(len(products), 5)

        img_res = self.client.get('/images/chem-phenoil.svg')
        self.assertEqual(img_res.status_code, 200)

    def test_auth_order_and_stock_deduction(self):
        reg_res = self.client.post(
            '/api/auth/register',
            data=json.dumps({'name': 'Karthik S', 'phone': '9876543210', 'password': 'pass1234'}),
            content_type='application/json',
        )
        self.assertEqual(reg_res.status_code, 201)
        token = reg_res.json()['sessionToken']

        me_res = self.client.get('/api/auth/me', HTTP_X_SESSION_TOKEN=token)
        self.assertEqual(me_res.status_code, 200)
        self.assertEqual(me_res.json()['user']['name'], 'Karthik S')

        order_res = self.client.post(
            '/api/orders',
            data=json.dumps(
                {
                    'customerName': 'Karthik S',
                    'customerPhone': '9876543210',
                    'deliveryZoneId': 'attur-bus-stand',
                    'customerAddress': 'Near Bus Stand',
                    'notes': 'Morning',
                    'items': [{'productId': 'chem-phenoil', 'variantId': 'phen-1l', 'quantity': 2}],
                }
            ),
            content_type='application/json',
            HTTP_X_SESSION_TOKEN=token,
        )
        self.assertEqual(order_res.status_code, 201)
        order_data = order_res.json()
        self.assertEqual(order_data['subtotal'], 100)
        self.assertEqual(order_data['deliveryFee'], 20)
        self.assertEqual(order_data['totalAmount'], 120)
        self.assertIn('https://wa.me/', order_data['whatsappUrl'])

        phenoil = Product.objects.get(id='chem-phenoil')
        self.assertEqual(phenoil.variants[0]['stockCount'], 38)

        mine_res = self.client.get('/api/orders/mine', HTTP_X_SESSION_TOKEN=token)
        self.assertEqual(mine_res.status_code, 200)
        self.assertEqual(len(mine_res.json()), 1)

        logout_res = self.client.post('/api/auth/logout', HTTP_X_SESSION_TOKEN=token)
        self.assertEqual(logout_res.status_code, 200)
        self.assertFalse(CustomerUser.objects.get(phone='9876543210').is_logged_in)

    def test_feedback_rating_and_admin_endpoints(self):
        fb_res = self.client.post(
            '/api/feedback',
            data=json.dumps(
                {
                    'customerName': 'Meena',
                    'phone': '9123456789',
                    'productId': 'chem-acid',
                    'rating': 5,
                    'message': 'Very effective cleaning acid!',
                }
            ),
            content_type='application/json',
        )
        self.assertEqual(fb_res.status_code, 201)
        self.assertEqual(PrivateFeedback.objects.count(), 1)

        # Wrong PIN rejected
        bad_verify = self.client.post(
            '/api/admin/verify',
            data=json.dumps({'pin': '0000'}),
            content_type='application/json',
        )
        self.assertEqual(bad_verify.status_code, 401)

        # Correct PIN accepted
        ok_verify = self.client.post(
            '/api/admin/verify',
            data=json.dumps({'pin': '1234'}),
            content_type='application/json',
        )
        self.assertEqual(ok_verify.status_code, 200)

        fb_admin = self.client.get('/api/admin/feedback', HTTP_X_ADMIN_PIN='1234')
        self.assertEqual(fb_admin.status_code, 200)
        self.assertEqual(len(fb_admin.json()), 1)
        fb_id = fb_admin.json()[0]['id']

        read_res = self.client.patch(f'/api/admin/feedback/{fb_id}/read', HTTP_X_ADMIN_PIN='1234')
        self.assertEqual(read_res.status_code, 200)
        self.assertTrue(PrivateFeedback.objects.get(id=fb_id).is_read)

        create_prod = self.client.post(
            '/api/admin/products',
            data=json.dumps(
                {
                    'nameEn': 'Glass Cleaner',
                    'nameTa': 'கண்ணாடி சுத்திகரிப்பான்',
                    'variants': [
                        {
                            'id': 'gc-500',
                            'labelEn': '500 ml',
                            'labelTa': '500 மி.லி',
                            'volumeMl': 500,
                            'price': 45,
                            'stockCount': 20,
                        }
                    ],
                }
            ),
            content_type='application/json',
            HTTP_X_ADMIN_PIN='1234',
        )
        self.assertEqual(create_prod.status_code, 201)
        self.assertEqual(Product.objects.count(), 6)

        # Update settings
        upd_settings = self.client.put(
            '/api/admin/settings',
            data=json.dumps({'whatsappNumber': '919999888877'}),
            content_type='application/json',
            HTTP_X_ADMIN_PIN='1234',
        )
        self.assertEqual(upd_settings.status_code, 200)
        self.assertEqual(StoreSettings.objects.get(id=1).whatsapp_number, '919999888877')
