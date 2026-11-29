import { useTranslations, useLocale } from 'next-intl';
import { Button } from '@/components/ui/Button';

export function AiosHero() {
  const t = useTranslations('aios.hero');
  const locale = useLocale();

  return (
    <section className="relative overflow-hidden pt-28 pb-16 md:pt-36 md:pb-24">
      <div className="container-x">
        {/* Kicker — marque · produit · tagline */}
        <p className="hero-in font-mono text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">
          {t('brand')} · <span className="text-accent-2">{t('product')}</span> · {t('tagline')}
        </p>

        {/* Titre principal — très grand */}
        <h1 className="hero-rise mt-6 max-w-[18ch] text-display font-semibold tracking-tight [animation-delay:100ms]">
          {t('title')}
        </h1>

        {/* Définition — acronyme + analogie (pour les non-techniques) */}
        <p className="hero-rise mt-6 max-w-2xl text-base font-medium text-text md:text-lg [animation-delay:150ms]">
          {t.rich('definition', {
            g: (c) => <em className="not-italic font-semibold text-accent">{c}</em>,
          })}
        </p>

        {/* Sous-titre — contient <k> */}
        <p className="hero-rise mt-5 max-w-2xl text-lg font-medium text-text md:text-xl [animation-delay:250ms]">
          {t.rich('subtitle', {
            k: (c) => <em className="not-italic font-semibold text-accent-2">{c}</em>,
            g: (c) => <em className="not-italic font-semibold text-accent">{c}</em>,
          })}
        </p>

        {/* Sous-titre secondaire */}
        <p className="hero-rise mt-4 max-w-2xl text-text-muted [animation-delay:300ms]">
          {t('subtitle2')}
        </p>

        {/* CTA */}
        <div className="hero-in mt-9 flex flex-col gap-3 sm:flex-row sm:items-center [animation-delay:400ms]">
          <Button href={`/${locale}#contact`} variant="primary">
            {t('ctaPrimary')}
          </Button>
          <Button href="#architecture" variant="secondary" arrow={false}>
            {t('ctaSecondary')}
          </Button>
        </div>

        {/* Ligne live — point pulsé */}
        <div className="hero-in mt-8 flex items-center gap-2.5 font-mono text-xs text-text-muted [animation-delay:500ms]">
          <span className="inline-block h-2 w-2 animate-pulse rounded-full bg-accent" />
          {t('live')}
        </div>
      </div>
    </section>
  );
}
