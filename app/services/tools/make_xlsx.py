import sys, json
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
from openpyxl.utils import get_column_letter
from openpyxl.chart import BarChart, LineChart, PieChart, Reference

payload = json.loads(sys.argv[1])
out = sys.argv[2]
wb = Workbook()
# remove default
wb.remove(wb.active)
header_font = Font(bold=True, color='FFFFFF')
header_fill = PatternFill('solid', fgColor='2F5F9B')
thin = Side(style='thin', color='999999')
border = Border(left=thin, right=thin, top=thin, bottom=thin)

for si, sheet in enumerate(payload.get('sheets') or []):
    name = str(sheet.get('name') or f'Sheet{si+1}')[:31]
    ws = wb.create_sheet(title=name)
    title = sheet.get('title')
    row_idx = 1
    if title:
        ws.cell(row=row_idx, column=1, value=str(title)).font = Font(bold=True, size=14)
        row_idx += 2
    headers = sheet.get('headers') or []
    rows = sheet.get('rows') or []
    if headers:
        for ci,h in enumerate(headers, start=1):
            cell = ws.cell(row=row_idx, column=ci, value=str(h))
            cell.font = header_font; cell.fill = header_fill; cell.alignment = Alignment(horizontal='center'); cell.border = border
        header_row = row_idx
        row_idx += 1
        for r in rows:
            for ci in range(1, len(headers)+1):
                val = r[ci-1] if isinstance(r,(list,tuple)) and (ci-1) < len(r) else ''
                # try number
                if isinstance(val, str):
                    vs = val.strip().replace(',','')
                    if vs.replace('.','',1).isdigit():
                        try: val = float(vs) if '.' in vs else int(vs)
                        except Exception: pass
                cell = ws.cell(row=row_idx, column=ci, value=val)
                cell.border = border
                if isinstance(val,(int,float)): cell.alignment = Alignment(horizontal='right')
            row_idx += 1
        # autosize
        for ci,h in enumerate(headers, start=1):
            max_len = len(str(h))
            for r in rows[:200]:
                if isinstance(r,(list,tuple)) and (ci-1) < len(r): max_len = max(max_len, len(str(r[ci-1])))
            ws.column_dimensions[get_column_letter(ci)].width = min(max(10, max_len+2), 40)
        # optional chart
        chart_cfg = sheet.get('chart')
        if chart_cfg and rows and len(headers) >= 2:
            ctype = str(chart_cfg.get('type') or 'bar').lower()
            if ctype == 'line': chart = LineChart()
            elif ctype == 'pie': chart = PieChart()
            else: chart = BarChart()
            chart.title = str(chart_cfg.get('title') or title or name)
            data = Reference(ws, min_col=2, max_col=len(headers), min_row=header_row, max_row=header_row+len(rows))
            cats = Reference(ws, min_col=1, min_row=header_row+1, max_row=header_row+len(rows))
            chart.add_data(data, titles_from_data=True)
            try: chart.set_categories(cats)
            except Exception: pass
            ws.add_chart(chart, f"A{row_idx+1}")
    else:
        ws.cell(row=row_idx, column=1, value='(No data)')

if not wb.sheetnames: wb.create_sheet('Sheet1')
wb.save(out)
print(out)

