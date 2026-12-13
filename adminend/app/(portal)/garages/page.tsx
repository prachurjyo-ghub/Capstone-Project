"use client";

import { useEffect, useState, type FormEvent } from "react";
import { ActionForm } from "@/components/action-form";
import { FormDialog } from "@/components/management";
import { Button } from "@/components/ui";
import { api, message as errorMessage } from "@/lib/api";

type Garage = {
  id: string; name: string; contactPhone: string; endsAt: string; amount: number | null;
  published: boolean; status: "Active" | "Expired" | "Terminated";
  owner?: Member;
  mechanics: Member[];
};

type Member = { id: string; username: string; user: { email: string; fullName: string | null } };

function ResetPassword({ garageId, member }: { garageId: string; member: Member }) {
  return <FormDialog
    title={`Reset password for ${member.user.fullName || member.username}`}
    trigger={<Button size="sm" variant="secondary">Reset password</Button>}
  >
    <p className="mb-4 text-sm text-muted-foreground">Share the new password privately with {member.user.email || member.username}. Resetting signs them out.</p>
    <ActionForm
      endpoint={`/admin/garages/${garageId}/members/${member.id}/reset-password`}
      submit="Reset password"
      resetOnSuccess
      fields={[{ name: "password", label: "New password (4 to 6 digits)", type: "password", required: true, inputMode: "numeric", pattern: "[0-9]{4,6}", maxLength: 6 }]}
    />
  </FormDialog>;
}

export default function GaragesPage() {
  const [garages, setGarages] = useState<Garage[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const reload = async () => setGarages(await api<Garage[]>("/admin/garages"));

  useEffect(() => {
    let current = true;
    api<Garage[]>("/admin/garages").then((items) => { if (current) setGarages(items); })
      .catch((failure) => { if (current) setError(errorMessage(failure)); })
      .finally(() => { if (current) setLoading(false); });
    return () => { current = false; };
  }, []);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const amount = String(values.get("amount")).trim();
    if (amount && !/^\d{1,8}(\.\d{1,2})?$/.test(amount)) {
      setError("Enter a valid BDT amount with up to two decimal places.");
      return;
    }
    setBusy(true); setError(""); setNotice("");
    try {
      await api<{ garageId: string }>("/admin/garages", {
        method: "POST",
        body: JSON.stringify({
          garageName: values.get("garageName"), name: values.get("name"),
          username: values.get("username") || undefined, email: values.get("email"), password: values.get("password"), contactPhone: values.get("contactPhone"), months: Number(values.get("months")),
          amount: amount ? Math.round(Number(amount) * 100) : null,
        }),
      });
      setShowForm(false);
      setNotice("Garage created. Share the sign-in details privately with the owner.");
      await reload();
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  async function terminate(garage: Garage) {
    if (!window.confirm(`Terminate access for ${garage.name}?`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/admin/garages/${garage.id}/terminate`, { method: "POST" });
      await reload();
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  return (
    <div className="grid gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h1 className="text-2xl font-bold">Garages</h1><p className="text-sm text-muted-foreground">Manage garage accounts and access periods.</p></div>
        <button className="rounded-lg bg-primary px-4 py-2.5 font-semibold text-primary-foreground" type="button" onClick={() => setShowForm((current) => !current)}>{showForm ? "Close form" : "Create Garage"}</button>
      </div>
      {error && <p role="alert" className="rounded-lg border p-3 text-danger">{error}</p>}
      {notice && <p role="status" className="rounded-lg border p-3">{notice}</p>}
      {showForm && <form className="panel grid gap-4 p-4 sm:grid-cols-2" onSubmit={create}>
        {([["garageName", "Garage name", "text"], ["name", "Owner full name", "text"],
          ["contactPhone", "Owner contact phone", "tel"]] as const).map(([name, label, type]) =>
          <label className="label grid gap-1" key={name}>{label}<input className="field" name={name} type={type} required /></label>,
        )}
        <label className="label grid gap-1">Owner username<input className="field" name="username" autoComplete="username" minLength={3} maxLength={64} required /></label>
        <label className="label grid gap-1">Owner email (optional)<input className="field" name="email" type="email" /></label>
        <label className="label grid gap-1">Owner password (4 to 6 digits)<input className="field" name="password" type="password" autoComplete="new-password" inputMode="numeric" pattern="[0-9]{4,6}" maxLength={6} required /></label>
        <label className="label grid gap-1">Access duration (months)<input className="field" name="months" type="number" min="1" max="120" defaultValue="1" required /></label>
        <label className="label grid gap-1">Amount received (BDT)<input className="field" name="amount" inputMode="decimal" /></label>
        <button className="self-end rounded-lg bg-primary px-4 py-2.5 font-semibold text-primary-foreground" type="submit" disabled={busy}>Save garage</button>
      </form>}
      <div className="grid gap-3">
        {loading && <p role="status">Loading garages…</p>}
        {!loading && !garages.length && <p className="panel p-4 text-muted-foreground">No garages have been created.</p>}
        {garages.map((garage) => <article className="panel grid gap-4 p-4" key={garage.id}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><h2 className="font-bold">{garage.name}</h2><p className="text-sm">{garage.contactPhone}</p></div>
            <div><p className="font-semibold">{garage.status} · {garage.published && garage.status === "Active" ? "Listed" : "Hidden"}</p><p>Ends {new Date(garage.endsAt).toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka" })}</p><p>Received {garage.amount === null ? "—" : `৳${(garage.amount / 100).toFixed(2)}`}</p></div>
            {garage.status !== "Terminated" && <button className="field w-auto text-danger" type="button" disabled={busy} onClick={() => void terminate(garage)}>Terminate access</button>}
          </div>
          {garage.owner && <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <p className="break-all text-sm">Owner · {garage.owner.user.fullName} · {garage.owner.user.email || garage.owner.username}</p>
            <ResetPassword garageId={garage.id} member={garage.owner} />
          </div>}
          {garage.mechanics.map((member) => <div key={member.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
            <p className="break-all text-sm">Mechanic · {member.user.fullName} · {member.user.email || member.username}</p>
            <ResetPassword garageId={garage.id} member={member} />
          </div>)}
        </article>)}
      </div>
    </div>
  );
}
