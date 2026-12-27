import { Suspense } from 'react';

import { getDictionary } from '@/i18n';
import { DictionaryProvider } from '@/components/providers/DictionaryProvider';
import { LoginClient } from './LoginClient';

export default async function LoginPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<React.JSX.Element> {
  const { locale } = await params;
  const dict = await getDictionary(locale);
  return (
    <DictionaryProvider dict={dict}>
      <Suspense fallback={null}>
        <LoginClient copy={dict.login} />
      </Suspense>
    </DictionaryProvider>
  );
}
