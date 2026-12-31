# VerbaCore SDK Configuration

```ts
import { VerbaCore } from '@verbacore/sdk';

const client = new VerbaCore({
  apiKey: process.env.VERBACORE_API_KEY!,
  baseUrl: 'https://verbacore.onrender.com',
  timeoutMs: 70_000,
});

void client;
```
