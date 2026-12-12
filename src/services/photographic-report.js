import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'

async function getJpegThumbnail(url) {
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`Não foi possível baixar uma fotografia (${response.status}). Atualize os dados e tente novamente.`)
  }

  const bitmap = await createImageBitmap(await response.blob())
  const scale = Math.min(1, 320 / bitmap.width, 240 / bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')
  if (!context) {
    bitmap.close()
    throw new Error('O navegador não conseguiu preparar uma fotografia para o PDF.')
  }

  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const thumbnail = {
    data: canvas.toDataURL('image/jpeg', 0.82),
    ratio: canvas.width / canvas.height,
  }
  bitmap.close()
  return thumbnail
}

export async function exportPhotographicReport(data) {
  const items = data.items.filter((item) => !item.archived)
  const photos = await Promise.all(items.map((item) => {
    const url = item.photos?.[0]?.url
    return url ? getJpegThumbnail(url) : null
  }))
  const doc = new jsPDF()
  const institutionName = data.institution.name || 'Inventário Institucional'

  doc.setFontSize(17)
  doc.text(institutionName, 14, 18, { maxWidth: 180 })
  doc.setFontSize(12)
  doc.text('Relatório fotográfico', 14, 27)
  doc.setFontSize(9)
  doc.text(`Período: ${data.institution.period || 'Não informado'}`, 14, 34)
  doc.text(`Responsável: ${data.institution.responsible || 'Não informado'}`, 14, 40)

  const environments = new Map(data.environments.map((environment) => [environment.id, environment.name]))
  const rows = items.map((item, index) => ({
    photo: photos[index] ? '' : 'Sem foto',
    name: item.name,
    environment: environments.get(item.environmentId) || 'Não informado',
    category: item.category,
    quantity: item.quantity,
    condition: item.condition,
    observations: item.observations || '',
  }))

  autoTable(doc, {
    startY: 46,
    columns: [
      { header: 'Foto', dataKey: 'photo' },
      { header: 'Material', dataKey: 'name' },
      { header: 'Ambiente', dataKey: 'environment' },
      { header: 'Categoria', dataKey: 'category' },
      { header: 'Qtd.', dataKey: 'quantity' },
      { header: 'Estado', dataKey: 'condition' },
      { header: 'Observações', dataKey: 'observations' },
    ],
    body: rows,
    margin: { left: 14, right: 14, bottom: 14 },
    styles: { fontSize: 7, cellPadding: 2, overflow: 'linebreak', valign: 'middle' },
    headStyles: { fillColor: [37, 99, 235] },
    rowPageBreak: 'avoid',
    columnStyles: {
      photo: { cellWidth: 24, minCellHeight: 24, halign: 'center' },
      name: { cellWidth: 34 },
      environment: { cellWidth: 32 },
      category: { cellWidth: 24 },
      quantity: { cellWidth: 12, halign: 'center' },
      condition: { cellWidth: 22 },
      observations: { cellWidth: 34 },
    },
    didDrawCell: ({ section, column, row, cell }) => {
      if (section !== 'body' || column.dataKey !== 'photo') return
      const thumbnail = photos[row.index]
      if (!thumbnail) return

      const maxWidth = cell.width - 4
      const maxHeight = cell.height - 4
      const width = Math.min(maxWidth, maxHeight * thumbnail.ratio)
      const height = width / thumbnail.ratio
      doc.addImage(
        thumbnail.data,
        'JPEG',
        cell.x + (cell.width - width) / 2,
        cell.y + (cell.height - height) / 2,
        width,
        height,
      )
    },
  })

  const totalPages = doc.getNumberOfPages()
  for (let page = 1; page <= totalPages; page += 1) {
    doc.setPage(page)
    doc.setFontSize(8)
    doc.text(`${page} / ${totalPages}`, 196, 287, { align: 'right' })
  }

  return doc.output('blob')
}
