function extOf(name) {
  const i = name.lastIndexOf('.');
  return i < 0 ? '' : name.slice(i + 1).toLowerCase();
}

async function extractText(buffer, fileName) {
  const ext = extOf(fileName);

  if (['txt', 'md', 'json', 'csv', 'log', 'html', 'htm', 'xml', 'yaml', 'yml', 'srt', 'vtt'].includes(ext)) {
    return buffer.toString('utf8');
  }

  if (ext === 'pdf') {
    const pdfParse = require('pdf-parse');
    const out = await pdfParse(buffer);
    return out.text || '';
  }

  if (ext === 'docx') {
    const mammoth = require('mammoth');
    const out = await mammoth.extractRawText({ buffer });
    return out.value || '';
  }

  if (ext === 'doc') {
    return '（.doc 老格式暂不支持自动抽取，请在网盘里另存为 .docx 或 .pdf 后重试）';
  }

  return '（该文件类型暂不支持文本抽取：.' + ext + '）';
}

module.exports = { extractText };
