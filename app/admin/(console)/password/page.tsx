import PasswordForm from "../../../auth/PasswordForm";

export default function MyPassword() {
  return (
    <main className="adm-main">
      <h1 className="adm-h">My account</h1>
      <h2>Change password</h2>
      <PasswordForm after="/admin" label="Change password" />
      <p className="small">
        Lost your authenticator app? That can&apos;t be fixed from here on purpose. See the recovery steps in docs/SUPABASE.md.
      </p>
    </main>
  );
}
