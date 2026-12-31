# Translate

```ts
import { VerbaCore } from '@verbacore/sdk';

const client = new VerbaCore({ apiKey: process.env.VERBACORE_API_KEY! });

const result = await client.translate({
  text: 'Hello, how are you?',
  sourceLanguage: 'en',
  targetLanguage: 'es',
});

console.log(result.translatedText);
```
