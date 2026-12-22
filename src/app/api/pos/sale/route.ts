import { NextResponse } from 'next/server';
import { hasPermission, requirePermission } from '@/lib/auth';
import { getAsyncDb } from '@/lib/db/adapter';
import { completeSaleSchema } from '@/lib/validation';
import { completeSaleAtomic } from '@/lib/db/transactions';
import { getErrorMessage } from '@/lib/http';

export async function POST(req: Request) {
  const auth = await requirePermission('create_bills');
  if (auth.error) return auth.error;

  try {
    const body = await req.json();
    const parsed = completeSaleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Invalid sale payload', issues: parsed.error.issues },
        { status: 400 }
      );
    }

    const hasDiscount =
      parsed.data.overallDiscountRupees > 0 ||
      parsed.data.overallDiscountPercent > 0 ||
      parsed.data.items.some((i) => (i.discountRupees ?? 0) > 0 || (i.discountPercent ?? 0) > 0);
    if (hasDiscount && !hasPermission(auth.user, 'give_discounts')) {
      return NextResponse.json(
        { error: 'Permission denied: "give_discounts" is required to apply discounts.' },
        { status: 403 }
      );
    }

    const db = getAsyncDb(auth.user.workspaceMode);
    const result = await completeSaleAtomic(db, {
      ...parsed.data,
      businessId: auth.user.businessId,
      userId: auth.user.userId,
      userName: auth.user.name,
    });

    return NextResponse.json({ ok: true, ...result }, { status: 201 });
  } catch (err) {
    return NextResponse.json({ error: getErrorMessage(err) }, { status: 400 });
  }
}
