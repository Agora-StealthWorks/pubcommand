import { redirect } from "next/navigation";

/**
 * The console has no Overview page: its numbers (organizations, active staff, platform audit
 * events) are on the PubCommand home page (app.<root>), for staff only. The console opens on
 * Organizations.
 */
export default function AdminHome() {
  redirect("/orgs");
}
