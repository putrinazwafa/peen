import { NextResponse } from "next/server";
import { getSupabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("projects")
      .select("*")
      .order("is_archived", { ascending: true })
      .order("created_at", { ascending: false });

    if (error) throw error;
    return NextResponse.json({ data: data ?? [] });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal memuat daftar proyek.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const title = String(body.title ?? "").trim();
    const category = String(body.category ?? "KKP").trim() || "KKP";
    const supervisor = String(body.supervisor ?? "").trim();
    const targetDate = body.target_date ? String(body.target_date).trim() : null;
    const milestones = Array.isArray(body.milestones) ? body.milestones : [];
    const revisions = Array.isArray(body.revisions) ? body.revisions : [];

    if (!title) {
      return NextResponse.json({ error: "Judul proyek wajib diisi." }, { status: 400 });
    }

    const supabase = getSupabaseAdmin();
    const { data, error } = await supabase
      .from("projects")
      .insert({
        title,
        category,
        supervisor,
        target_date: targetDate || null,
        milestones,
        revisions,
      })
      .select("*")
      .single();

    if (error) throw error;
    return NextResponse.json({ data }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gagal membuat proyek baru.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
