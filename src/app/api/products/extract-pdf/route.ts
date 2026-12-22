import { NextResponse } from 'next/server';
import { extractText, getDocumentProxy } from 'unpdf';
import { requirePermission } from '@/lib/auth';
import { parseProductsFromText } from '@/lib/document-parser';
import { getErrorMessage } from '@/lib/http';

export async function POST(req: Request) {
  const auth = await requirePermission('manage_inventory');
  if (auth.error) return auth.error;

  try {
    const form = await req.formData();
    const file = form.get('file') as File | null;
    if (!file) {
      return NextResponse.json({ error: 'Please select a PDF file.' }, { status: 400 });
    }
    if (file.size > 15 * 1024 * 1024) {
      return NextResponse.json({ error: 'PDF exceeds 15 MB limit.' }, { status: 400 });
    }
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      return NextResponse.json({ error: 'Only .pdf files are accepted here.' }, { status: 400 });
    }

    const bytes = new Uint8Array(await file.arrayBuffer());
    const pdf = await getDocumentProxy(bytes);
    const { totalPages, text } = await extractText(pdf, { mergePages: true });
    const rawText = String(text || '').trim();
    const products = parseProductsFromText(rawText);

    return NextResponse.json({
      ok: true,
      fileName: file.name,
      totalPages,
      rawText,
      isScannedLikely: rawText.length < 25,
      products,
    });
  } catch (err) {
    return NextResponse.json(
      { error: `Could not read PDF: ${getErrorMessage(err)}` },
      { status: 400 }
    );
  }
}
