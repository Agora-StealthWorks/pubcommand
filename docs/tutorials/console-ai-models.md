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

## Test another model on a real request

1. Click a feature, then click the time of one of its **Recent requests**.
2. You see what was sent and what the AI answered.
3. Under **Test bench**, type up to three models (or pick from the list), for example `claude-sonnet-5-5`.
4. Click **Run test** and wait: the button says **Waiting for the models…** until they answer.
5. Compare the answers, the time and the cost side by side with the **Original**.

Tests don't change anything in the app and are left out of the feature's numbers. Each one costs about what the original request did.

## Change a feature's model

1. On **AI Models** (or a feature's page), type the model in the feature's **Model** box.
2. Click **Save**. Every later request of that feature uses the new model within a minute.
3. To go back to the model PubCommand picked, click **Reset**.

## Tips

- Test a model on a few real requests before you switch.
- Cheaper models (like `claude-haiku-5-5`) are faster but can miss things; check their answers closely.
- Any model on OpenRouter works, for example `google/gemini-4-hydrogen`. A model name OpenRouter doesn't have is refused.

## Common questions

| Question | Answer |
| --- | --- |
| Why can't I change the Promo Model readers? | They're **Locked**: the Promo Model is tuned to their model. Try other models in **Promos → Promo Model → Playground**. |
| Why can't I test some requests? | Requests with a PDF or image, very long requests, and requests older than 30 days aren't kept in full, so they can't be sent again. You can run up to 20 tests an hour. |
| How long are requests kept? | What was sent and answered: 30 days. The numbers: 180 days. |
| What if the new model doesn't work? | PubCommand quietly tries the default model again, so people aren't stuck. You'll see the failed tries in the feature's numbers. Click **Reset** to stop using it. |
| Why is a model refused for some features? | Features that read PDFs or images or search the web only work with Claude models. |
| Why can't I see the request for some features? | Testimonials, form results and Intel and iSpy emails hold people's contact details, so only the numbers are kept. |
| Who can see this page? | Staff who can manage apps. Every change and test is in the audit log. |
