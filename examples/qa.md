# Question Answering

```ts
import { VerbaCore } from '@verbacore/sdk';

const client = new VerbaCore({ apiKey: process.env.VERBACORE_API_KEY! });

const result = await client.qa({
  context: 'VerbaCore was founded in 2026 and exposes a public text intelligence API.',
  question: 'When was VerbaCore founded?',
  maxAnswerLength: 64,
});

console.log(result.answer);
console.log(result.isAnswerable);
console.log(result.supportingQuotes);
```
