import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  HeadingLevel,
  ImageRun,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';

export interface ClientDocxSummaryRow {
  label: string;
  value: string;
}

export interface ClientDocxExportInput {
  title: string;
  docType: string;
  firmName: string;
  firmSubtitle?: string;
  footerNote?: string;
  stampText?: string;
  logoBase64?: string;
  status: 'draft' | 'approved';
  statusLabel?: string;
  hideDraftBanner?: boolean;
  summaryRows?: ClientDocxSummaryRow[];
  tableColumns?: string[];
  tableRows?: string[][];
  version: number;
  content: string;
  citations?: string[];
}

function base64ToUint8Array(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function parseLogoImageClient(
  logoBase64?: string
): { type: 'png' | 'jpg' | 'gif' | 'bmp'; data: Uint8Array } | null {
  if (!logoBase64 || typeof logoBase64 !== 'string') return null;
  const trimmed = logoBase64.trim();
  const match = /^data:image\/(png|jpeg|jpg|gif|bmp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(trimmed);
  if (!match) return null;
  const rawExt = match[1].toLowerCase();
  const type: 'png' | 'jpg' | 'gif' | 'bmp' =
    rawExt === 'jpeg' ? 'jpg' : (rawExt as 'png' | 'jpg' | 'gif' | 'bmp');
  const b64 = match[2].replace(/\s+/g, '');
  if (!b64 || b64.length > 4_000_000) return null;
  const data = base64ToUint8Array(b64);
  if (data.byteLength === 0) return null;
  return { type, data };
}

/**
 * Generates an official RTL Word (.docx) Blob directly inside the browser
 * so Word export works 100% offline and on static Firebase Hosting (Spark)
 * without requiring a Node.js backend.
 */
export async function generateLegalDocxBlobClient(input: ClientDocxExportInput): Promise<Blob> {
  const statusBanner =
    input.statusLabel ||
    (input.status === 'approved'
      ? `مستند قانوني معتمد — الإصدار رقم ${input.version}`
      : `مسودة أولية غير معتمدة — الإصدار رقم ${input.version} (تخضع لمراجعة واعتماد المحامي)`);

  const subtitleText =
    input.firmSubtitle || 'مكتب المحاماة والاستشارات القانونية والتوثيق';
  const footerText =
    input.footerNote || 'جميع الحقوق محفوظة · صادر عبر منصة المحامي الشاطر';
  const stampTitle = input.stampText || 'ختم المكتب / توقيع المحامي';
  const parsedLogo = parseLogoImageClient(input.logoBase64);

  const logoParagraphs = parsedLogo
    ? [
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: 100 },
          children: [
            new ImageRun({
              type: parsedLogo.type,
              data: parsedLogo.data,
              transformation: {
                width: 96,
                height: 72,
              },
            }),
          ],
        }),
      ]
    : [];

  const summaryTable =
    Array.isArray(input.summaryRows) && input.summaryRows.length > 0
      ? [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            visuallyRightToLeft: true,
            rows: input.summaryRows.slice(0, 30).map(
              (row) =>
                new TableRow({
                  children: [
                    new TableCell({
                      width: { size: 32, type: WidthType.PERCENTAGE },
                      shading: { fill: 'F8FAFC' },
                      children: [
                        new Paragraph({
                          bidirectional: true,
                          alignment: AlignmentType.RIGHT,
                          spacing: { before: 60, after: 60 },
                          children: [
                            new TextRun({
                              text: row.label,
                              bold: true,
                              font: 'Arial',
                              size: 22,
                              color: '334155',
                              rightToLeft: true,
                            }),
                          ],
                        }),
                      ],
                    }),
                    new TableCell({
                      width: { size: 68, type: WidthType.PERCENTAGE },
                      children: [
                        new Paragraph({
                          bidirectional: true,
                          alignment: AlignmentType.RIGHT,
                          spacing: { before: 60, after: 60 },
                          children: [
                            new TextRun({
                              text: row.value || '—',
                              font: 'Arial',
                              size: 22,
                              color: '0F172A',
                              rightToLeft: true,
                            }),
                          ],
                        }),
                      ],
                    }),
                  ],
                })
            ),
          }),
          new Paragraph({
            spacing: { after: 180 },
            children: [],
          }),
        ]
      : [];

  const structuredDataTable =
    Array.isArray(input.tableColumns) &&
    input.tableColumns.length > 0 &&
    Array.isArray(input.tableRows) &&
    input.tableRows.length > 0
      ? [
          new Table({
            width: { size: 100, type: WidthType.PERCENTAGE },
            visuallyRightToLeft: true,
            rows: [
              new TableRow({
                tableHeader: true,
                children: input.tableColumns.slice(0, 12).map(
                  (col) =>
                    new TableCell({
                      shading: { fill: 'FEF3C7' },
                      children: [
                        new Paragraph({
                          bidirectional: true,
                          alignment: AlignmentType.RIGHT,
                          spacing: { before: 70, after: 70 },
                          children: [
                            new TextRun({
                              text: String(col || ''),
                              bold: true,
                              font: 'Arial',
                              size: 20,
                              color: '78350F',
                              rightToLeft: true,
                            }),
                          ],
                        }),
                      ],
                    })
                ),
              }),
              ...input.tableRows.slice(0, 200).map(
                (row, rowIdx) =>
                  new TableRow({
                    children: input.tableColumns!.slice(0, 12).map(
                      (_, colIdx) =>
                        new TableCell({
                          shading: rowIdx % 2 === 1 ? { fill: 'F8FAFC' } : undefined,
                          children: [
                            new Paragraph({
                              bidirectional: true,
                              alignment: AlignmentType.RIGHT,
                              spacing: { before: 60, after: 60 },
                              children: [
                                new TextRun({
                                  text: String(row[colIdx] ?? '—'),
                                  font: 'Arial',
                                  size: 19,
                                  color: '0F172A',
                                  rightToLeft: true,
                                }),
                              ],
                            }),
                          ],
                        })
                    ),
                  })
              ),
            ],
          }),
          new Paragraph({
            spacing: { after: 200 },
            children: [],
          }),
        ]
      : [];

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
    Array.isArray(input.citations) && input.citations.length > 0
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

  const signatureParagraphs = [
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
      alignment: AlignmentType.LEFT,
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
  ];

  const doc = new Document({
    sections: [
      {
        properties: {},
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                bidirectional: true,
                alignment: AlignmentType.CENTER,
                border: {
                  top: {
                    color: 'CBD5E1',
                    space: 6,
                    style: BorderStyle.DASHED,
                    size: 4,
                  },
                },
                spacing: { before: 100 },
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
            ],
          }),
        },
        children: [
          ...logoParagraphs,
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.CENTER,
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: input.firmName || 'مكتب المحاماة والاستشارات القانونية',
                bold: true,
                font: 'Arial',
                size: 28,
                color: 'B45309',
                rightToLeft: true,
              }),
            ],
          }),
          new Paragraph({
            bidirectional: true,
            alignment: AlignmentType.CENTER,
            spacing: { after: 120 },
            border: {
              bottom: {
                color: 'B45309',
                space: 8,
                style: BorderStyle.SINGLE,
                size: 12,
              },
            },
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
          ...(input.hideDraftBanner
            ? []
            : [
                new Paragraph({
                  bidirectional: true,
                  alignment: AlignmentType.CENTER,
                  spacing: { before: 120, after: 160 },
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
              ]),
          new Paragraph({
            heading: HeadingLevel.HEADING_1,
            bidirectional: true,
            alignment: AlignmentType.CENTER,
            spacing: { before: 120, after: 240 },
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
          ...summaryTable,
          ...structuredDataTable,
          ...contentParagraphs,
          ...citationParagraphs,
          ...signatureParagraphs,
        ],
      },
    ],
  });

  return Packer.toBlob(doc);
}
