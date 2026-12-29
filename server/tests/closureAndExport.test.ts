import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { serializeToCsv } from '../services/exportService';

test('serializeToCsv añade BOM UTF-8, conserva S/D y protege fórmulas CSV', () => {
  const csv = serializeToCsv(
    ['Fecha', 'Valor', 'Texto', 'Cero'],
    [
      ['2026-11-01', null, 'Receta, "especial"', 0],
      ['2026-11-02', 4217, '=cmd|calc', -5]
    ]
  );

  assert.equal(csv.startsWith('\uFEFF'), true);
  const body = csv.slice(1).trim().split('\r\n');
  assert.equal(body[0], 'Fecha,Valor,Texto,Cero');
  assert.equal(body[1], '2026-11-01,S/D,"Receta, ""especial""",0');
  assert.equal(body[2], '2026-11-02,4217,\'=cmd|calc,-5');
});

test('ExcelJS genera y relee hojas con S/D y formatos numéricos Sumesa', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Prueba_Sumesa');
  ws.addRow(['Indicador', 'Valor', 'Porcentaje']);
  ws.addRow(['Visualizaciones', 83783, 0.0822]);
  ws.addRow(['Sin base', 'S/D', 'S/D']);

  const outBuf = Buffer.from(await wb.xlsx.writeBuffer());
  const wb2 = new ExcelJS.Workbook();
  await wb2.xlsx.load(outBuf as unknown as ArrayBuffer);

  const sheet = wb2.getWorksheet('Prueba_Sumesa');
  assert.ok(sheet);
  assert.equal(sheet.getRow(2).getCell(2).value, 83783);
  assert.equal(sheet.getRow(3).getCell(2).value, 'S/D');
});
