"""Luo esimerkki-Word-pohjan (public/tarjouspohja-esimerkki.docx) kaikilla paikkamerkeillä.
Yritys voi ladata tämän sovelluksesta, muokata ulkoasun Wordissa ja ladata takaisin.
Ajo: python scripts/make_sample_template.py
"""
import zipfile
from xml.sax.saxutils import escape

FONT = 'Calibri'


def run(text, bold=False, size=None, color=None):
    props = f'<w:rFonts w:ascii="{FONT}" w:hAnsi="{FONT}"/>'
    if bold:
        props += '<w:b/>'
    if color:
        props += f'<w:color w:val="{color}"/>'
    if size:
        props += f'<w:sz w:val="{size}"/>'
    return f'<w:r><w:rPr>{props}</w:rPr><w:t xml:space="preserve">{escape(text)}</w:t></w:r>'


def p(*runs, align=None, space_after=120):
    ppr = f'<w:spacing w:after="{space_after}"/>'
    if align:
        ppr += f'<w:jc w:val="{align}"/>'
    return f'<w:p><w:pPr>{ppr}</w:pPr>{"".join(runs)}</w:p>'


def cell(content, width, shade=None, align=None):
    tcpr = f'<w:tcW w:w="{width}" w:type="dxa"/>'
    if shade:
        tcpr += f'<w:shd w:val="clear" w:color="auto" w:fill="{shade}"/>'
    return f'<w:tc><w:tcPr>{tcpr}</w:tcPr>{p(content, align=align, space_after=40)}</w:tc>'


WIDTHS = [4300, 1300, 1300, 800, 1500]
borders = ''.join(f'<w:{b} w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>' for b in ['top', 'bottom', 'insideH'])
header = '<w:tr>' + ''.join(
    cell(run(t, bold=True, color='FFFFFF'), w, shade='0E7490', align=a)
    for t, w, a in zip(['Kuvaus', 'Määrä', 'À-hinta', 'Ale', 'Yhteensä'], WIDTHS, [None, 'right', 'right', 'right', 'right'])
) + '</w:tr>'
# Silmukka: {#rivit} rivin ensimmäisessä solussa ja {/rivit} viimeisessä toistaa koko taulukkorivin.
row = '<w:tr>' + ''.join(
    cell(run(t), w, align=a)
    for t, w, a in zip(['{#rivit}{kuvaus}', '{maara} {yksikko}', '{a_hinta}', '{ale}', '{rivisumma}{/rivit}'], WIDTHS, [None, 'right', 'right', 'right', 'right'])
) + '</w:tr>'
table = f'<w:tbl><w:tblPr><w:tblW w:w="9200" w:type="dxa"/><w:tblBorders>{borders}</w:tblBorders></w:tblPr><w:tblGrid>' + ''.join(
    f'<w:gridCol w:w="{w}"/>' for w in WIDTHS) + f'</w:tblGrid>{header}{row}</w:tbl>'

body = ''.join([
    p(run('{yritys}', bold=True, size=32, color='0E7490')),
    p(run('{yritys_osoite} · Y-tunnus {y_tunnus}', size=18, color='64748B'), space_after=360),
    p(run('TARJOUS {tarjousnumero}', bold=True, size=36)),
    p(run('Versio {versio} · Päiväys {paivays} · Voimassa {voimassa} asti', size=20, color='475569'), space_after=240),
    p(run('Asiakas: ', bold=True), run('{asiakas}, {asiakas_osoite}')),
    p(run('Kohde: ', bold=True), run('{kohde}'), space_after=240),
    p(run('{otsikko}', bold=True, size=28)),
    p(run('{kuvaus}'), space_after=240),
    table,
    p(run(''), space_after=60),
    p(run('Veroton yhteensä {veroton}'), align='right', space_after=40),
    p(run('ALV {alv}'), align='right', space_after=40),
    p(run('Yhteensä {yhteensa}', bold=True, size=26), align='right', space_after=240),
    p(run('{#on_kotitalousvahennys}Kotitalousvähennykseen oikeuttava työn osuus {kotitalousvahennys} (sis. alv).{/on_kotitalousvahennys}', size=18, color='475569')),
    p(run('Ehdot', bold=True)),
    p(run('{ehdot}', size=20), space_after=360),
    p(run('Ystävällisin terveisin')),
    p(run('{allekirjoittaja}', bold=True), space_after=0),
    p(run('{titteli}'), space_after=0),
    p(run('{yritys}'), space_after=480),
    p(run('{yritys} · {puhelin} · {sahkoposti} · {verkkosivu} · IBAN {iban}', size=16, color='94A3B8'), align='center'),
])

document = f'''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>'''

content_types = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>'''
rels = '''<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>'''

with zipfile.ZipFile('public/tarjouspohja-esimerkki.docx', 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('[Content_Types].xml', content_types)
    z.writestr('_rels/.rels', rels)
    z.writestr('word/document.xml', document)
print('public/tarjouspohja-esimerkki.docx')
