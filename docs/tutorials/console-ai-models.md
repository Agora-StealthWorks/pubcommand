---
title: See and change the AI models (staff)
app: console
category: Platform staff
audience: platform-admin
order: 40
summary: "See how fast, costly and reliable each AI feature is, switch a feature to another model, and test models on real requests first."
---

# See and change the AI models (staff)

**Who it's for:** PubCommand staff who can manage apps · **Where:** the console → **Admin Settings → AI Models**

## What it is

Every time PubCommand asks an AI something (analyzing a promo, answering in BrainChat, reading an iSpy email…) it is recorded. **AI Models** shows, for each of these features:

- **Requests**: how many times it ran
- **Typical**: how long most answers take (half finish faster)
- **95% within**: how long nearly all answers take
- **Failed**: how often it went wrong
- **Cost**: what it cost (from OpenRouter)
- **Model**: the AI model it uses

## When to use it

- A feature feels slow or keeps failing.
- The AI bill went up and you want to know which feature did it.
- A new model came out and you want to know if it is better or cheaper for one feature.

## See how the AI is doing

1. In the console, open **Admin Settings → AI Models**.
2. Pick **24 hours**, **7 days** or **30 days** at the top right.
3. Look at the tiles (total requests, cost, failures, the slowest feature) and the **Cost per day** bars (red bars had many failures).
4. Click a feature's name to see its own numbers and its recent requests.

## Compare models for a feature

1. On **AI Models**, click **Compare & change** next to a feature (or click the feature's name).
2. In **Compare models**, pick up to three models. Click a box, type to search (for example `gemini` or `gpt`), and pick one. Every model shows its price.
3. The table shows right away what each model would cost **per request** and **per month** for this feature, and how that compares with the model it uses now (**vs now**).
4. Choose how many real requests to test on (**1**, **3** or **5**) and click **Run comparison**. Wait until the button stops saying **Waiting for the models…**.
5. Under **Latest comparisons**, see for each model how many requests it answered, how long it took, and what it really cost. **fastest** and **cheapest** are marked.
6. Click **Read the answers side by side** to compare the answers with the original.

Comparisons don't change anything in the app and are left out of the feature's numbers. Each one costs about what the original requests did, per model.

## Change a feature's model

1. Open the feature (**Compare & change**).
2. Under **Model this feature uses**, click the box, search, and pick a model.
3. Click **Save**. Every later request of that feature uses the new model within a minute.
4. To go back to the model PubCommand picked, click **Reset to default**.

## Test one request

Click the time of a request under **Recent requests** to see exactly what was sent and answered, and send just that request to up to three models.

## MCP Advisor (super admins)

AI Models has two tabs: **Dashboard** (everything above) and **MCP Advisor**. The MCP Advisor shows how AI agents use the PubCommand MCP: what fails, what is refused, what is slow and what is unused, with a suggested fix for each finding. Click **Ask the advisor** for a short AI report; a new one is also written every night. See the guide "Connect and control AI agents on the PubCommand MCP (staff)" for more.

## Tips

- Test a model on a few real requests before you switch.
- Cheaper models (like `claude-haiku-5-5`) are faster but can miss things; check their answers closely.
- Any model on OpenRouter works, for example `google/gemini-4-hydrogen`. A model name OpenRouter doesn't have is refused.

## Common questions

| Question | Answer |
| --- | --- |
| Why can't I change the Promo Model readers? | They're **Locked**: the Promo Model is tuned to their model. Try other models in **Promos → Promo Model → Playground**. |
| Why can't I compare on some features? | Features whose requests have a PDF or image, or that keep only the numbers, have no requests that can be sent again. The price estimates still work. |
| Why can't I test some requests? | Requests with a PDF or image, very long requests, and requests older than 30 days aren't kept in full, so they can't be sent again. You can run up to 60 model calls an hour (one model on one request is one call), and one test may cost at most about $5. |
| How long are requests kept? | What was sent and answered: 30 days. The numbers: 180 days. |
| What if the new model doesn't work? | PubCommand quietly tries the default model again, so people aren't stuck. You'll see the failed tries in the feature's numbers. Click **Reset** to stop using it. |
| Why is a model refused for some features? | Features that read PDFs or images or search the web only work with Claude models. |
| Why can't I see the request for some features? | Testimonials, form results and Intel and iSpy emails hold people's contact details, so only the numbers are kept. |
| Who can see this page? | Staff who can manage apps. Every change and test is in the audit log. |
