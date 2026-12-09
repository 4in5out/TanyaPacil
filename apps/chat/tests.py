import json
from io import BytesIO, StringIO
from pathlib import Path
from unittest.mock import patch

from django.core.management import call_command
from django.test import TestCase
from django.urls import reverse
from pypdf import PdfReader

from apps.chat.models import ChatMessage
from apps.chat.plugins import run_input_plugins
from apps.chat.plugins.code_reader import MAX_CODE_LENGTH
from apps.chat.services.retriever import _chunk_text, retrieve_relevant_resources
from apps.resources.models import Resource, ResourceCategory


class TanyaPacilFlowTests(TestCase):
    def setUp(self):
        self.cat = ResourceCategory.objects.create(name='DDP1 Python')
        self.resource = Resource.objects.create(
            title='DDP1 Recursion Guide',
            category=self.cat,
            resource_type=Resource.TYPE_NOTE,
            summary='Base case and recursive case explanation.',
            extracted_text='Recursion requires a base case to avoid RecursionError in Python.',
        )

    def test_vn_home_page_loads(self):
        resp = self.client.get(reverse('chat:index'))
        self.assertEqual(resp.status_code, 200)
        self.assertContains(resp, 'Pak Chill')
        self.assertContains(resp, 'vn-dialogue-dock')
        self.assertContains(resp, 'btnAttachCode')
        self.assertContains(resp, 'codeEditorModal')
        self.assertContains(resp, 'code_input_plugin.js')

    def test_resources_api_returns_active_resources(self):
        resp = self.client.get(reverse('resources:list_api'))
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(len(data['resources']), 1)
        self.assertEqual(data['resources'][0]['title'], 'DDP1 Recursion Guide')

        detail_resp = self.client.get(reverse('resources:detail_api', args=[self.resource.id]))
        self.assertEqual(detail_resp.status_code, 200)
        detail = detail_resp.json()
        self.assertEqual(detail['title'], 'DDP1 Recursion Guide')
        self.assertIn('Recursion requires a base case', detail['content'])

        missing_resp = self.client.get(reverse('resources:detail_api', args=[999999]))
        self.assertEqual(missing_resp.status_code, 404)

        dl_resp = self.client.get(reverse('resources:download_pdf', args=[self.resource.id]))
        self.assertEqual(dl_resp.status_code, 200)
        self.assertEqual(dl_resp['Content-Type'], 'application/pdf')
        self.assertIn('attachment;', dl_resp['Content-Disposition'])
        self.assertIn('.pdf', dl_resp['Content-Disposition'])
        reader = PdfReader(BytesIO(dl_resp.content))
        self.assertGreaterEqual(len(reader.pages), 1)
        extracted = '\n'.join(p.extract_text() or '' for p in reader.pages)
        self.assertIn('DDP1 Recursion Guide', extracted)
        self.assertIn('base case', extracted)

    @patch('apps.chat.views.ask_pak_chill', return_value='Ini penjelasan rekursi dari Pak Chill!')
    def test_chat_send_history_and_reset(self, _mock_ask):
        send_resp = self.client.post(
            reverse('chat:send_api'),
            data=json.dumps({'message': 'How does recursion work in Python?'}),
            content_type='application/json',
        )
        self.assertEqual(send_resp.status_code, 200)
        payload = send_resp.json()
        self.assertIn('reply', payload)
        self.assertTrue(len(payload['citations']) >= 1)
        self.assertEqual(payload['citations'][0]['title'], 'DDP1 Recursion Guide')
        self.assertEqual(ChatMessage.objects.count(), 2)

        hist_resp = self.client.get(reverse('chat:history_api'))
        self.assertEqual(hist_resp.status_code, 200)
        self.assertEqual(len(hist_resp.json()['messages']), 2)

        reset_resp = self.client.post(reverse('chat:reset_api'))
        self.assertEqual(reset_resp.status_code, 200)
        self.assertEqual(reset_resp.json()['status'], 'reset')


class CodeReaderPluginTests(TestCase):
    def setUp(self):
        self.cat = ResourceCategory.objects.create(name='DDP1 Python')
        self.resource = Resource.objects.create(
            title='DDP1 Recursion Guide',
            category=self.cat,
            resource_type=Resource.TYPE_NOTE,
            summary='Base case and recursive case explanation.',
            extracted_text='Recursion requires a base case to avoid RecursionError in Python.',
        )

    def test_plain_question_is_not_misclassified_as_code(self):
        ctx = run_input_plugins('Pak Chill, bedanya for loop sama while loop di Python apa ya?')
        self.assertNotIn('code_reader', ctx.metadata)
        self.assertEqual(ctx.prompt_sections, [])

    def test_raw_python_code_detection_and_ast_recursion_analysis(self):
        raw_input = (
            'Kenapa fungsi ini infinite recursion?\n'
            'def faktorial(n):\n'
            '    return n * faktorial(n - 1)\n'
        )
        ctx = run_input_plugins(raw_input)
        meta = ctx.metadata.get('code_reader')
        self.assertIsNotNone(meta)
        self.assertEqual(meta['language'], 'python')
        self.assertTrue(meta['syntax_ok'])
        self.assertIn('recursion', meta['concepts'])
        self.assertIn('function', meta['concepts'])
        self.assertIn('recursion', ctx.rag_query)
        self.assertIn('```python', ctx.display_markdown)
        self.assertIn('01 | def faktorial(n):', ctx.prompt_sections[0])

    def test_python_syntax_error_detection_reports_line_number(self):
        broken_code = 'def halo(nama)\n    print(nama)\n'
        ctx = run_input_plugins('', code_snippet={'content': broken_code, 'language': 'python'})
        meta = ctx.metadata['code_reader']
        self.assertFalse(meta['syntax_ok'])
        self.assertIn('baris 1', meta['syntax_error'])
        self.assertIn('SyntaxError', ctx.prompt_sections[0])

    def test_dangerous_code_is_never_executed(self):
        side_effect_code = 'import os\nraise RuntimeError("MUST_NOT_RUN")\nos.system("echo pwned")\n'
        ctx = run_input_plugins('', code_snippet={'content': side_effect_code, 'language': 'python'})
        meta = ctx.metadata['code_reader']
        self.assertTrue(meta['syntax_ok'])
        self.assertIn('module import', meta['concepts'])

    @patch('apps.chat.views.ask_pak_chill', return_value='Baris 2 belum punya base case nih!')
    def test_send_api_accepts_code_only_attachment_and_retrieves_rag(self, mock_ask):
        code = 'def fib(n):\n    return fib(n - 1) + fib(n - 2)\n'
        resp = self.client.post(
            reverse('chat:send_api'),
            data=json.dumps({
                'message': '',
                'code_snippet': {
                    'content': code,
                    'language': 'auto',
                    'filename': 'latihan_rekursi.py',
                },
            }),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 200)
        data = resp.json()
        self.assertEqual(data['code_analysis']['language'], 'python')
        self.assertEqual(data['code_analysis']['filename'], 'latihan_rekursi.py')
        self.assertIn('recursion', data['code_analysis']['concepts'])
        self.assertTrue(any(c['title'] == 'DDP1 Recursion Guide' for c in data['citations']))

        # Verify Gemini received numbered code in extra_context
        _, kwargs = mock_ask.call_args
        self.assertIn('01 | def fib(n):', kwargs['extra_context'])

        # Verify Backlog stores clean fenced Markdown
        user_msg = ChatMessage.objects.filter(sender=ChatMessage.SENDER_USER).first()
        self.assertIn('`latihan_rekursi.py`', user_msg.content)
        self.assertIn('```python', user_msg.content)

    def test_send_api_rejects_oversized_code_snippet(self):
        resp = self.client.post(
            reverse('chat:send_api'),
            data=json.dumps({
                'message': 'Cek kode ini',
                'code_snippet': {
                    'content': 'x = 1\n' * ((MAX_CODE_LENGTH // 6) + 20),
                    'language': 'python',
                },
            }),
            content_type='application/json',
        )
        self.assertEqual(resp.status_code, 400)
        self.assertIn('error', resp.json())


class PastExamResourcesTests(TestCase):
    def test_question_aware_chunking_keeps_questions_intact_and_adds_toc(self):
        sample = (
            "# UTS Sample\n\n---\n"
            "### Soal 1 — Diamond\nPertanyaan diamond.\nKunci: loop.\n\n---\n"
            "### Soal 2 — VLOOKUP\nPertanyaan vlookup.\nKunci: index.\n"
        )
        chunks = _chunk_text(sample)
        self.assertEqual(len(chunks), 3)
        self.assertIn("Daftar Soal:", chunks[0])
        self.assertIn("Soal 1 — Diamond", chunks[0])
        self.assertIn("Soal 2 — VLOOKUP", chunks[0])
        self.assertIn("Pertanyaan vlookup", chunks[2])
        self.assertIn("Kunci: index", chunks[2])

    def test_seed_resources_loads_all_past_exams_and_rag_retrieves_specific_questions(self):
        out = StringIO()
        call_command('seed_resources', stdout=out)
        self.assertGreaterEqual(Resource.objects.filter(is_active=True).count(), 39)
        self.assertEqual(Resource.objects.filter(category__name='Bank Soal UTS').count(), 3)
        self.assertEqual(Resource.objects.filter(category__name='Bank Soal UAS').count(), 3)

        # Idempotent re-run
        call_command('seed_resources', stdout=out)
        self.assertEqual(Resource.objects.filter(category__name='Bank Soal UTS').count(), 3)

        # Specific question retrieval across UTS & UAS packs
        queries = [
            ('UTS 2023 vlookup', 'vlookup'),
            ('UTS 2024 make_username ASCII', 'make_username'),
            ('UTS 2025 affine_cipher', 'affine_cipher'),
            ('UAS 2024 FlyingCar multiple inheritance', 'FlyingCar'),
            ('UAS 2025 OddSquareRange iterator', 'OddSquareRange'),
            ('enumerate_rows generator dictionary', 'enumerate_rows'),
        ]
        for query, expected_token in queries:
            chunks = retrieve_relevant_resources(query, top_k=3)
            self.assertTrue(chunks, f'No chunks retrieved for {query}')
            combined = '\n'.join(c.snippet for c in chunks)
            self.assertIn(expected_token, combined, f'{expected_token} missing for query: {query}')

    def test_fixture_contains_no_student_pii_from_scanned_exam(self):
        fixture_path = Path('apps/resources/fixtures/ddp1_resources.json')
        raw = fixture_path.read_text(encoding='utf-8')
        self.assertNotIn('David Liman', raw)
        self.assertNotIn('2506601956', raw)
