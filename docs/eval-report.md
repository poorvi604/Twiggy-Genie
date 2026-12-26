# Twiggy Genie — End-to-End Evaluation Report

Generated: 2026-12-26T12:41:59.587Z  
Model: `openai/gpt-oss-120b`  
Run Status: **RATE_LIMITED**

## Aggregate Metrics

| Metric | Value |
| --- | --- |
| Run status | **RATE_LIMITED (stopped early)** |
| Rate-limit category | **RATE_LIMIT_RPD** |
| Rate-limit reset | retry in 14m24s, retry-after=864s, reset-requests=24h0m0s |
| Completed intents | **1 / 40** |
| Remaining intents | **39** |
| Number of intents tested | **1** |
| Successful intents (PASS) | **0** |
| Failed intents (FAIL) | **1** |
| Inconclusive intents | **0** |
| Success rate | **0%** *(inconclusive not counted as pass)* |
| Total constraint violations | **1** |
| Average MCP tool calls per intent | **1** (total: 1) |
| Average response latency | **9906 ms** |
| Actual Groq tokens used | 1,459 (1,249 prompt + 210 completion across 1/1 intents) |
| Estimated AI API cost | **Rate not set** |

## Per-Intent Results

| ID | City | Diet | Request | Status | MCP Tool Calls | Latency | Tokens | Notes / Checks |
| ---: | --- | --- | --- | --- | --- | ---: | ---: | --- |
| #1 | Bengaluru | veg | order something spicy under 300 that arrives in 30 minu | **FAIL** | 1 (search_restaurants) | 9906 ms | 1459 | Runtime error: Groq RATE_LIMIT_RPD (429): 429 {"error":{"message":"Rate limit reached for model `openai/gpt-oss-120b` in organization `org_01kpqk7d08f1fshc8vpakv9w6t` service tier `on_demand` on requests per day (RPD): Limit 100, Used 100, Requested 1. Please try again in 14m24s. Need more tokens? Upgrade to Dev Tier today at https://console.groq.com/settings/billing","type":"requests","code":"rate_limit_exceeded"}} [retry-after=864, x-ratelimit-remaining-requests=0, x-ratelimit-reset-requests=24h0m0s] |
