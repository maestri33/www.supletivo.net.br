import { describe, expect, it } from 'vitest';
import { faq } from '../../src/data/faq';
import { cardLine, pixBRL } from '../../src/data/price';
import { formatBRL, parseCommercialPrice } from '../../src/lib/commercial-pricing';
import { updateStructuredPrices } from '../../src/lib/edge-pricing';

const PAYMENT_QUESTION = 'Quais são as formas de pagamento?';

const quote = parseCommercialPrice({
  pix: '1615.00',
  card: { installments: 12, installment: '159.90', total: '1918.80' },
  promo_pix: '999.00',
  promo_card: null,
  anchor_full: '1615.00',
});

const liveCardLine = `12x de ${formatBRL(159.9)}`;
const guideDescription =
  `Parou de estudar? Veja como terminar o ensino médio sendo adulto: EJA online, certificado válido no Brasil inteiro e matrícula pelo celular em ${cardLine} no cartão.`;
const plainDescription = 'Estudos 100% online com flexibilidade de horários pelo celular ou computador.';

const schema = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'Course',
      description: plainDescription,
      offers: { '@type': 'AggregateOffer', priceCurrency: 'BRL', lowPrice: '999', highPrice: '1188', offerCount: '2' },
    },
    { '@type': 'WebPage', name: 'Como terminar o ensino médio', description: guideDescription },
    {
      '@type': 'FAQPage',
      mainEntity: faq.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: { '@type': 'Answer', text: item.a },
      })),
    },
  ],
};

const answers = (output: any) =>
  new Map<string, string>(output['@graph'][2].mainEntity.map((entry: any) => [entry.name, entry.acceptedAnswer.text]));

describe('FAQ payment answer', () => {
  const payment = faq.find((item) => item.q === PAYMENT_QUESTION)!;

  it('wraps both amounts in the hooks the pricing rewrite targets', () => {
    expect(payment.html).toContain(`<span data-price-card-line>${cardLine}</span>`);
    expect(payment.html).toContain(`<span data-price-pix-val>${pixBRL}</span>`);
  });

  it('keeps the structured-data text identical to the visible sentence', () => {
    expect(payment.html!.replace(/<[^>]+>/g, '')).toBe(payment.a);
  });
});

describe('structured data follows the live quote', () => {
  it('rewrites the price sentence of the FAQ answer and leaves the other answers alone', () => {
    const output = answers(updateStructuredPrices(schema, quote));
    expect(output.get(PAYMENT_QUESTION)).toBe(
      `Você pode pagar em ${liveCardLine} no cartão de crédito ou ${formatBRL(999)} à vista no Pix. A escolha é feita na matrícula, dentro do app.`,
    );
    for (const item of faq.filter((entry) => entry.q !== PAYMENT_QUESTION)) {
      expect(output.get(item.q)).toBe(item.a);
    }
  });

  it('rewrites a description that quotes the instalment', () => {
    const output = updateStructuredPrices(schema, quote);
    expect(output['@graph'][1].description).toBe(guideDescription.replace(cardLine, liveCardLine));
    expect(output['@graph'][0].description).toBe(plainDescription);
  });

  it('still updates the offer totals', () => {
    const output = updateStructuredPrices(schema, quote);
    expect(output['@graph'][0].offers).toMatchObject({ lowPrice: '999', highPrice: '1918.8' });
  });
});

describe('structured data without a quote', () => {
  const output = updateStructuredPrices(schema, null);

  it('drops the question whose answer quotes a price and keeps the others', () => {
    const remaining = answers(output);
    expect(remaining.has(PAYMENT_QUESTION)).toBe(false);
    expect(remaining.size).toBe(faq.length - 1);
  });

  it('drops a description that quotes a price and keeps one that does not', () => {
    expect(output['@graph'][1]).not.toHaveProperty('description');
    expect(output['@graph'][1].name).toBe('Como terminar o ensino médio');
    expect(output['@graph'][0].description).toBe(plainDescription);
  });

  it('never leaves a monetary amount behind', () => {
    expect(JSON.stringify(output)).not.toMatch(/R\$\s*\d/);
  });
});
