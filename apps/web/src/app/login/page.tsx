import { redirect } from "next/navigation";
import { isLoggedIn, login } from "@/lib/auth";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await isLoggedIn()) redirect("/");
  const { error } = await searchParams;

  async function submit(formData: FormData) {
    "use server";
    const password = String(formData.get("password") ?? "");
    if (await login(password)) redirect("/");
    redirect("/login?error=1");
  }

  return (
    <div>
      <h1>Login</h1>
      <p className="muted">Pemakaian pribadi — satu password dari <code>ADMIN_PASSWORD</code> di .env.</p>
      {error && <p>Password salah.</p>}
      <form action={submit} className="card">
        <p><label>Password<br /><input name="password" type="password" required autoFocus /></label></p>
        <button type="submit">Masuk</button>
      </form>
    </div>
  );
}
