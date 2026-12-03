import { redirect } from "next/navigation";

/** The Graph tab was replaced by the Brain Map; old links land there. */
export default function MainGraphPage() {
  redirect("/brain/map");
}
