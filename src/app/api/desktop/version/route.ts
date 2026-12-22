import { NextResponse } from 'next/server';

const DESKTOP_LATEST_VERSION = '1.2.0';

export async function GET() {
  return NextResponse.json(
    {
      appVersion: DESKTOP_LATEST_VERSION,
      minVersion: '1.0.0',
      webBuildId: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || 'dev',
      releaseUrl: 'https://github.com/TAFJIL309/printhub/releases/latest',
      installerUrl:
        'https://github.com/TAFJIL309/printhub/releases/download/v1.2.0/PRINT-HUB-ERP-Setup-1.2.0.exe',
      portableUrl:
        'https://github.com/TAFJIL309/printhub/releases/download/v1.2.0/PRINT-HUB-ERP-Portable-1.2.0.exe',
      notes: 'Big UPI QR payment popup, Edit & Delete on all entries, and improved offline/online auto-sync.',
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
