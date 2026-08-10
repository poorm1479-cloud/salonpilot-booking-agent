import { redirect } from "next/navigation";

export default function LegacyInboxRedirect() {
  redirect("/dashboard/book-link");
}
