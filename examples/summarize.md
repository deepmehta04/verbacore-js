# Summarize

```ts
import { VerbaCore } from '@verbacore/sdk';

const client = new VerbaCore({ apiKey: process.env.VERBACORE_API_KEY! });

const result = await client.summarize({
  text: 'VerbaCore provides text intelligence APIs for developers.',
  style: 'concise',
  maxLength: 120,
  language: 'en',
});

console.log(result.summary);
```
