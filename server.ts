import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '12mb' }));

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error(
      'GEMINI_API_KEY belum dikonfigurasi pada environment server. Periksa panel Settings > Secrets.'
    );
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function parseApiError(err: unknown): { status: number; message: string } {
  const raw = err instanceof Error ? err.message : String(err);
  if (raw.includes('API_KEY_INVALID') || raw.includes('PERMISSION_DENIED') || raw.includes('403')) {
    return {
      status: 403,
      message:
        'Akses Gemini API ditolak atau API key tidak valid. Periksa kunci API pada panel Settings > Secrets.',
    };
  }
  if (raw.includes('RESOURCE_EXHAUSTED') || raw.includes('429')) {
    return {
      status: 429,
      message:
        'Kuota permintaan Gemini API sedang terlampaui. Coba beberapa saat lagi atau periksa kuota di Settings > Secrets.',
    };
  }
  return { status: 500, message: raw || 'Terjadi kesalahan saat memproses analisa AI.' };
}

// 1. Extract & verify Surat Jalan from uploaded image/PDF or raw text
app.post('/api/ai/extract-surat-jalan', async (req, res) => {
  try {
    const { text, fileBase64, mimeType, defaultAnalyst } = req.body ?? {};
    if (!text && !fileBase64) {
      res.status(400).json({ error: 'Masukkan teks dokumen atau unggah file surat jalan terlebih dahulu.' });
      return;
    }

    const ai = getGeminiClient();

    const promptText = `Anda adalah auditor Cost Control senior. Ekstrak data Surat Jalan (Delivery Note) dan perbandingan PO dari dokumen atau teks berikut ke dalam format JSON terstruktur.
Aturan:
- Jika suatu nilai numerik tidak tertulis eksplisit, gunakan estimasi yang logis dari dokumen atau 0 jika benar-benar tidak ada.
- Gunakan format tanggal YYYY-MM-DD (default ke tanggal hari ini jika tidak ditemukan).
- Kategori harus salah satu dari: "Material", "Logistik", "Subkontraktor", "Alat Berat", "Consumable", "Lainnya".
- Status yang disarankan harus salah satu dari: "Perlu Cek", "Sesuai", "Anomali", "Ditolak". Pilih "Anomali" jika terdapat indikasi selisih kuantitas, perbedaan harga satuan, tanggal surat jalan lebih awal dari PO, atau dokumen tidak lengkap.
- analystName gunakan "${typeof defaultAnalyst === 'string' && defaultAnalyst.trim() ? defaultAnalyst.trim() : 'Tim Cost Control'}" jika nama analis tidak tercantum.
- Tulis catatan audit singkat dalam Bahasa Indonesia pada field "notes".`;

    const inputParts: Array<
      | { type: 'text'; text: string }
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'document'; mime_type: string; data: string }
    > = [];

    if (fileBase64 && typeof fileBase64 === 'string' && mimeType && typeof mimeType === 'string') {
      const cleanBase64 = fileBase64.includes(',') ? fileBase64.split(',')[1] : fileBase64;
      if (mimeType.startsWith('image/')) {
        inputParts.push({ type: 'image', mime_type: mimeType, data: cleanBase64 });
      } else {
        inputParts.push({ type: 'document', mime_type: mimeType, data: cleanBase64 });
      }
    }

    inputParts.push({
      type: 'text',
      text: text && typeof text === 'string' ? `${promptText}\n\nData / Catatan Tambahan:\n${text}` : promptText,
    });

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: inputParts,
      system_instruction:
        'Anda adalah sistem ekstraksi dan verifikasi dokumen Cost Control yang akurat dalam Bahasa Indonesia.',
      generation_config: { thinking_level: 'low' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            sjNumber: { type: 'string' },
            poNumber: { type: 'string' },
            date: { type: 'string' },
            poDate: { type: 'string' },
            vendor: { type: 'string' },
            project: { type: 'string' },
            itemName: { type: 'string' },
            category: {
              type: 'string',
              enum: ['Material', 'Logistik', 'Subkontraktor', 'Alat Berat', 'Consumable', 'Lainnya'],
            },
            unit: { type: 'string' },
            poQty: { type: 'number' },
            sjQty: { type: 'number' },
            poUnitPrice: { type: 'number' },
            sjUnitPrice: { type: 'number' },
            analystName: { type: 'string' },
            status: { type: 'string', enum: ['Perlu Cek', 'Sesuai', 'Anomali', 'Ditolak'] },
            notes: { type: 'string' },
          },
          required: [
            'sjNumber',
            'poNumber',
            'date',
            'poDate',
            'vendor',
            'project',
            'itemName',
            'category',
            'unit',
            'poQty',
            'sjQty',
            'poUnitPrice',
            'sjUnitPrice',
            'analystName',
            'status',
            'notes',
          ],
        },
      },
    });

    const rawJson = interaction.output_text?.trim();
    if (!rawJson) {
      res.status(502).json({ error: 'Model tidak mengembalikan hasil ekstraksi dokumen.' });
      return;
    }

    const parsed = JSON.parse(rawJson);
    res.json({ extracted: parsed });
  } catch (err) {
    const { status, message } = parseApiError(err);
    res.status(status).json({ error: message });
  }
});

// 2. Deep AI Anomaly Detection across delivery notes dataset
app.post('/api/ai/detect-anomalies', async (req, res) => {
  try {
    const { deliveryNotes } = req.body ?? {};
    if (!Array.isArray(deliveryNotes) || deliveryNotes.length === 0) {
      res.status(400).json({ error: 'Tidak ada data surat jalan untuk dianalisa.' });
      return;
    }

    const limitedNotes = deliveryNotes.slice(0, 60);
    const ai = getGeminiClient();

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: `Analisa daftar Surat Jalan Cost Control berikut dan identifikasi seluruh anomali biaya, kuantitas, harga satuan, potensi duplikasi, selisih tanggal PO vs SJ, atau risiko pembengkakan biaya antar vendor/proyek.

Data Surat Jalan (JSON):
${JSON.stringify(limitedNotes)}

Kembalikan daftar anomali terstruktur yang benar-benar didukung oleh angka di atas. Jangan mengarang ID yang tidak ada; setiap "deliveryNoteId" wajib persis sama dengan field "id" pada input. Jika suatu surat jalan benar-benar bersih tanpa anomali, jangan dimasukkan. Maksimal 15 temuan anomali paling signifikan.`,
      system_instruction:
        'Anda adalah auditor forensik Cost Control berpengalaman. Berikan deskripsi dan rekomendasi tajam, konkret, berbasis angka dalam Bahasa Indonesia.',
      generation_config: { thinking_level: 'medium' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            anomalies: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  deliveryNoteId: { type: 'string' },
                  anomalyType: {
                    type: 'string',
                    enum: [
                      'Selisih Kuantitas',
                      'Lonjakan Harga',
                      'Duplikasi Surat Jalan',
                      'Anomali Tanggal',
                      'Overbudget Biaya',
                      'Dokumen Tidak Lengkap',
                    ],
                  },
                  severity: { type: 'string', enum: ['Tinggi', 'Sedang', 'Rendah'] },
                  financialImpact: { type: 'number' },
                  description: { type: 'string' },
                  recommendation: { type: 'string' },
                },
                required: [
                  'deliveryNoteId',
                  'anomalyType',
                  'severity',
                  'financialImpact',
                  'description',
                  'recommendation',
                ],
              },
            },
          },
          required: ['anomalies'],
        },
      },
    });

    const rawJson = interaction.output_text?.trim();
    if (!rawJson) {
      res.status(502).json({ error: 'Model tidak mengembalikan hasil deteksi anomali.' });
      return;
    }

    const parsed = JSON.parse(rawJson);
    res.json({ anomalies: Array.isArray(parsed.anomalies) ? parsed.anomalies : [] });
  } catch (err) {
    const { status, message } = parseApiError(err);
    res.status(status).json({ error: message });
  }
});

// 3. Generate Executive Cost Control & Data Analyst Recap
app.post('/api/ai/generate-recap', async (req, res) => {
  try {
    const { periodLabel, analystScope, metrics, analystBreakdown, topAnomalies, topFindings } =
      req.body ?? {};
    if (!metrics) {
      res.status(400).json({ error: 'Ringkasan metrik diperlukan untuk membuat rekap data analyst.' });
      return;
    }

    const ai = getGeminiClient();

    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: `Susun laporan Rekapitulasi Data Analyst & Cost Control eksekutif berdasarkan data aktual berikut:

Periode: ${periodLabel || 'Periode Berjalan'}
Cakupan Analis: ${analystScope || 'Semua Analyst'}
Ringkasan Metrik:
${JSON.stringify(metrics)}

Performa per Data Analyst:
${JSON.stringify(analystBreakdown || [])}

Anomali Utama:
${JSON.stringify((topAnomalies || []).slice(0, 12))}

Temuan Audit (Findings) Utama:
${JSON.stringify((topFindings || []).slice(0, 12))}

Buatlah:
1. "title": Judul laporan ringkas dan formal.
2. "executiveSummary": Paragraf komprehensif (3-4 paragraf terstruktur) dalam Bahasa Indonesia yang membahas kepatuhan surat jalan, pola penyimpangan biaya terbesar, efektivitas temuan audit (cost saving), dan evaluasi kinerja data analyst.
3. "keyRisks": Array berisi 3 hingga 5 risiko biaya paling kritis (masing-masing 1 kalimat padat dengan konteks vendor/proyek).
4. "recommendations": Array berisi 3 hingga 5 langkah perbaikan operasional konkret untuk tim Cost Control & Procurement.`,
      system_instruction:
        'Anda adalah Head of Cost Control & Audit Analytics. Tulis laporan manajemen yang lugas, berbasis angka Rupiah yang presisi, tanpa basa-basi.',
      generation_config: { thinking_level: 'medium' },
      store: false,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            title: { type: 'string' },
            executiveSummary: { type: 'string' },
            keyRisks: { type: 'array', items: { type: 'string' } },
            recommendations: { type: 'array', items: { type: 'string' } },
          },
          required: ['title', 'executiveSummary', 'keyRisks', 'recommendations'],
        },
      },
    });

    const rawJson = interaction.output_text?.trim();
    if (!rawJson) {
      res.status(502).json({ error: 'Model tidak mengembalikan laporan rekap.' });
      return;
    }

    const parsed = JSON.parse(rawJson);
    res.json({ recap: parsed });
  } catch (err) {
    const { status, message } = parseApiError(err);
    res.status(status).json({ error: message });
  }
});

// 4. Upload screenshot evidence to Imgur using server-side Client-ID
app.post('/api/imgur/upload', async (req, res) => {
  try {
    const clientId = process.env.IMGUR_CLIENT_ID?.trim();
    if (!clientId) {
      res.status(503).json({
        error:
          'IMGUR_CLIENT_ID belum dikonfigurasi pada server (Settings > Secrets). Anda tetap bisa menempel link Imgur secara manual.',
      });
      return;
    }

    const { imageBase64 } = req.body ?? {};
    if (!imageBase64 || typeof imageBase64 !== 'string') {
      res.status(400).json({ error: 'Data gambar screenshot tidak ditemukan.' });
      return;
    }

    const cleanBase64 = imageBase64.includes(',') ? imageBase64.split(',')[1] : imageBase64;
    if (!cleanBase64 || cleanBase64.length > 14_000_000) {
      res.status(400).json({ error: 'Ukuran gambar melebihi batas maksimal (~10 MB).' });
      return;
    }

    const form = new URLSearchParams();
    form.set('image', cleanBase64);
    form.set('type', 'base64');

    const imgurRes = await fetch('https://api.imgur.com/3/image', {
      method: 'POST',
      headers: {
        Authorization: `Client-ID ${clientId}`,
      },
      body: form,
    });

    const payload = (await imgurRes.json().catch(() => ({}))) as {
      success?: boolean;
      data?: { link?: string; error?: string };
    };

    if (!imgurRes.ok || !payload.success || !payload.data?.link) {
      const detail =
        typeof payload.data?.error === 'string'
          ? payload.data.error
          : `Upload ke Imgur gagal (HTTP ${imgurRes.status}).`;
      res.status(imgurRes.status >= 400 ? imgurRes.status : 502).json({ error: detail });
      return;
    }

    res.json({ url: payload.data.link });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menghubungi layanan Imgur.';
    res.status(500).json({ error: msg });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VeriCost server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();
