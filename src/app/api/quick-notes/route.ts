import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const VALID_COLORS = new Set(["pink", "cream", "sky", "lavender"]);

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("quick_notes")
      .select("*")
      .order("is_pinned", { ascending: false })
      .order("updated_at", { ascending: false });

    if (error) throw error;
    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memuat catatan kilat.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const title = String(body.title ?? "").trim();
    const content = String(body.content ?? "").trim();
    const color = VALID_COLORS.has(String(body.color ?? "pink"))
      ? String(body.color)
      : "pink";
    const is_pinned = Boolean(body.is_pinned);

    if (!content) {
      return NextResponse.json({ error: "Isi catatan tidak boleh kosong." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("quick_notes")
      .insert({ title, content, color, is_pinned })
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal menyimpan catatan kilat.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
