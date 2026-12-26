from django.core.management.base import BaseCommand
from store.seed import ensure_seeded


class Command(BaseCommand):
    help = 'Seed initial Attur Home Care Chemicals settings, products, and ratings.'

    def handle(self, *args, **options):
        ensure_seeded()
        self.stdout.write(self.style.SUCCESS('Store seeded successfully.'))
