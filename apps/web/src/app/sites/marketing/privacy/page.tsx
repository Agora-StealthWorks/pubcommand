import type { Metadata } from "next";
import Link from "next/link";
import { BrandLogo, OWNER_NAME } from "@/components/brand";
import { MCP_NAME, mcpPublicLinks } from "@/features/agents/mcp-brand";
import { rootDomain } from "@/lib/auth";
import { currentRequest } from "@/lib/request";

export const metadata: Metadata = {
  title: "Privacy policy",
  description: `How PubCommand and the ${MCP_NAME} by ${OWNER_NAME} handle data when you connect an AI assistant.`,
};

/** Public privacy policy (root domain /privacy): the privacy link of the MCP directory listings and the OAuth metadata (op_policy_uri). */

const UPDATED = "December 3, 2026";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="space-y-2 text-ink">{children}</div>
    </section>
  );
}

export default async function PrivacyPage() {
  const request = await currentRequest();
  const links = mcpPublicLinks({ rootDomain: rootDomain(), requestHost: request.host });
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 space-y-8 px-4 py-12 text-sm leading-relaxed sm:px-6 sm:text-base">
      <header className="space-y-4">
        <Link href="/" aria-label="PubCommand home" className="inline-block">
          <BrandLogo className="h-9 w-auto" />
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">Privacy policy</h1>
        <p className="text-muted">
          PubCommand and the {MCP_NAME} are run by {OWNER_NAME}. This page explains what we collect when you use PubCommand through an AI assistant connected to the {MCP_NAME}, why, and how long we keep it.
          Last updated {UPDATED}.
        </p>
      </header>

      <Section title="Who can use it">
        <p>
          The {MCP_NAME} is for people who already have a PubCommand account through their organization. Your organization decides what its members and their AI agents can see and do. For data your organization
          keeps in PubCommand, your organization is responsible for how it is used; we process it on their behalf.
        </p>
      </Section>

      <Section title="What we collect through the MCP">
        <ul className="list-disc space-y-2 pl-5">
          <li>
            <strong>Your account identity.</strong> When you connect an assistant, you sign in with your PubCommand account (name and email address, which we already hold) and choose an organization. We create an
            agent record that belongs to you: its name, which AI platform it uses (for example Claude or ChatGPT) and its access level.
          </li>
          <li>
            <strong>The connecting app.</strong> The name the app registers with (for example &quot;Claude&quot;), its return addresses and, if it sends them, its icon and website address.
          </li>
          <li>
            <strong>Sign-in tokens.</strong> Access and refresh tokens and API keys. We store only a one-way fingerprint (hash) of each, never the token itself.
          </li>
          <li>
            <strong>A log of tool calls.</strong> For each call your agent makes: the tool&apos;s name, when, whether it worked, how long it took, which record it changed (type and id) and any error message. We
            do not log the full text your assistant sends or receives.
          </li>
          <li>
            <strong>Content your agent creates.</strong> Posts, drafts, Brain notes and other changes your agent makes are saved in your organization&apos;s PubCommand workspace like anything a person makes, with an
            entry in the organization&apos;s activity log saying which agent made it.
          </li>
        </ul>
      </Section>

      <Section title="What we do not collect">
        <ul className="list-disc space-y-2 pl-5">
          <li>Your conversations with the assistant. Only the tool calls it chooses to make reach PubCommand.</li>
          <li>Your AI account&apos;s password or billing details. Your assistant&apos;s AI usage stays on your own AI account; PubCommand does not bill for it and is not charged for it.</li>
          <li>Payment card details.</li>
        </ul>
      </Section>

      <Section title="How we use it">
        <ul className="list-disc space-y-2 pl-5">
          <li>To sign you in, check what your agent may do, and carry out what it asks.</li>
          <li>To show you and your organization&apos;s admins what each agent did, so you can review, undo, pause or remove it.</li>
          <li>To keep the service secure and working: rate limits, spotting misuse, fixing errors, and learning which tools help people so we can improve them.</li>
        </ul>
        <p>We do not sell personal data, and we do not use your organization&apos;s content to train third-party AI models.</p>
      </Section>

      <Section title="Who we share it with">
        <p>
          Your AI assistant receives the results of the tool calls it makes, under that assistant&apos;s own privacy terms. We use hosting and infrastructure providers to run PubCommand. We share data otherwise only
          when the law requires it.
        </p>
      </Section>

      <Section title="How long we keep it">
        <ul className="list-disc space-y-2 pl-5">
          <li>Access tokens expire after one hour. Refresh tokens expire after 60 days, and each use replaces the old one with a new one. Sign-in codes expire after ten minutes and work once.</li>
          <li>The tool-call log is kept for about six months, then deleted.</li>
          <li>Agent records and the content agents create stay in your organization&apos;s workspace until your organization removes them.</li>
        </ul>
      </Section>

      <Section title="Your choices">
        <ul className="list-disc space-y-2 pl-5">
          <li>Disconnect any time: remove the connector in your assistant, or pause or remove the agent in PubCommand under AI Agents MCP. Removing an agent ends all its tokens and keys at once.</li>
          <li>To see, correct or delete your personal data, contact your organization&apos;s PubCommand admin or us.</li>
        </ul>
      </Section>

      <Section title="Contact">
        <p>
          Questions about privacy or this page: contact {OWNER_NAME} through{" "}
          <a href={links.supportUrl} className="font-semibold text-accent">
            PubCommand Support
          </a>
          , or ask your organization&apos;s PubCommand admin to pass your question on.
        </p>
        <p>
          More about the {MCP_NAME}:{" "}
          <Link href="/mcp" className="font-semibold text-accent">
            how it works and how to connect
          </Link>
          .
        </p>
      </Section>
    </main>
  );
}
