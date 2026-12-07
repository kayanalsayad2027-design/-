import {
  AlignmentType,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  TextRun,
} from 'docx';

export interface DocxExportInput {
  title: string;
  docType: string;
  firmName: string;
  firmSubtitle?: string;
  footerNote?: string;
  stampText?: string;
  status: 'draft' | 'approved';
  version: number;
  content: string;
  citations: string[];
}

export async function generateLegalDocxBuffer(input: DocxExportInput): Promise<Buffer> {
  const statusBanner =
    input.status === 'approved'
      ? `مستند قانوني معتمد — الإصدار رقم ${input.version}`
      : `مسودة أولية غير معتمدة — الإصدار رقم ${input.version} (تخضع لمراجعة واعتماد المحامي)`;

  const subtitleText =
    input.firmSubtitle || 'مكتب المحاماة والاستشارات القانونية والتوثيق';
  const footerText =
    input.footerNote || 'جميع الحقوق محفوظة · صادر عبر منصة المساعد القانوني اليمني';
  const stampTitle = input.stampText || 'ختم المكتب / توقيع المحامي';

  const contentParagraphs = input.content
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .map(
      (line) =>
        new Paragraph({
          bidirectional: true,
          alignment: AlignmentType.RIGHT,
          spacing: { after: 140, line: 340 },
          children: [
            new TextRun({
              text: line || ' ',
              font: 'Arial',
              size: 26,
              rightToLeft: true,
            }),
          ],
        })
    );

  const citationParagraphs =
    input.citations.length > 0
      ? [
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.RIGHT,
            spacing: { before: 280, after: 120 },
            children: [
              new TextRun({
                text: 'الأسانيد والمراجع القانونية:',
                bold: true,
                font: 'Arial',
                size: 26,
                rightToLeft: true,
              }),
            ],
          }),
          ...input.citations.map(
            (cit) =>
              new Paragraph({
                bidirectional: true,
                alignment: AlignmentType.RIGHT,
                spacing: { after: 80 },
                children: [
                  new TextRun({
                    text: `• ${cit}`,
                    font: 'Arial',
                    size: 22,
                    rightToLeft: true,
                  }),
                ],
              })
          ),
        ]
      : [];

  const footerParagraphs = [
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.RIGHT,
      spacing: { before: 400, after: 60 },
      children: [
        new TextRun({
          text: `التاريخ: ${new Date().toLocaleDateString('ar-YE')}`,
          font: 'Arial',
          size: 22,
          rightToLeft: true,
        }),
      ],
    }),
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.RIGHT,
      spacing: { after: 200 },
      children: [
        new TextRun({
          text: `الاعتماد: ${stampTitle}`,
          bold: true,
          font: 'Arial',
          size: 24,
          rightToLeft: true,
        }),
      ],
    }),
    new Paragraph({
      bidirectional: true,
      alignment: AlignmentType.CENTER,
      spacing: { before: 200 },
      children: [
        new TextRun({
          text: footerText,
          italics: true,
          font: 'Arial',
          size: 18,
          color: '64748B',
          rightToLeft: true,
        }),
      ],
    }),
  ];

  const doc = new Document({
    sections: [
      {
        properties: {},
        children: [
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.CENTER,
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: input.firmName || 'مكتب المحاماة والاستشارات القانونية',
                bold: true,
                font: 'Arial',
                size: 26,
                color: 'B45309',
                rightToLeft: true,
              }),
            ],
          }),
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.CENTER,
            spacing: { after: 100 },
            children: [
              new TextRun({
                text: subtitleText,
                font: 'Arial',
                size: 20,
                color: '334155',
                rightToLeft: true,
              }),
            ],
          }),
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.CENTER,
            spacing: { after: 160 },
            children: [
              new TextRun({
                text: statusBanner,
                italics: true,
                font: 'Arial',
                size: 18,
                color: input.status === 'approved' ? '15803D' : 'B45309',
                rightToLeft: true,
              }),
            ],
          }),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            bidirectional: true,
            alignment: AlignmentType.CENTER,
            spacing: { after: 260 },
            children: [
              new TextRun({
                text: `${input.docType} — ${input.title}`,
                bold: true,
                font: 'Arial',
                size: 32,
                rightToLeft: true,
              }),
            ],
          }),
          ...contentParagraphs,
          ...citationParagraphs,
          ...footerParagraphs,
        ],
      },
    ],
  });

  return Packer.toBuffer(doc);
}
