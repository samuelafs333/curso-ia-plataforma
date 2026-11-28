#!/usr/bin/env python3
"""
build.py - Construtor da Plataforma Interativa de Estudos de IA Completa (Módulos 0 a 7 - 128 Aulas)
Lê os 8 arquivos Markdown de conteúdo, extrai aulas, gera flashcards, glossário,
8 laboratórios interativos, simulado completo, acordeão na barra lateral com persistência,
e compila uma aplicação web standalone 100% autossuficiente em dist/plataforma_estudos_ia_completa.html.
"""

import os
import re
import json

CONTENT_DIR = "/home/antigravity/curso-ia/conteudo"
OUTPUT_DIR = "/home/antigravity/curso-ia/plataforma/dist"
OUTPUT_FILE = os.path.join(OUTPUT_DIR, "plataforma_estudos_ia_completa.html")
TEMPLATE_FILE = os.path.join("/home/antigravity/curso-ia/plataforma", "template.html")

MODULOS_CONFIG = [
    (0, "Módulo 0", "Nivelamento Zero", os.path.join(CONTENT_DIR, "modulo_0_nivelamento.md")),
    (1, "Módulo 1", "Fundamentos da IA", os.path.join(CONTENT_DIR, "modulo_1_fundamentos.md")),
    (2, "Módulo 2", "Como Funcionam as IAs Modernas (LLMs)", os.path.join(CONTENT_DIR, "modulo_2_llms.md")),
    (3, "Módulo 3", "Hardware, Processamento e Infraestrutura", os.path.join(CONTENT_DIR, "modulo_3_hardware.md")),
    (4, "Módulo 4", "Engenharia de Prompt e Uso Avançado", os.path.join(CONTENT_DIR, "modulo_4_prompt.md")),
    (5, "Módulo 5", "Arquitetura Prática, Automação e Agentes", os.path.join(CONTENT_DIR, "modulo_5_agentes_rag.md")),
    (6, "Módulo 6", "Implementação Corporativa e Negócios", os.path.join(CONTENT_DIR, "modulo_6_corporativo.md")),
    (7, "Módulo 7", "Didática de Palco e Glossário IA", os.path.join(CONTENT_DIR, "modulo_7_palco_etica.md")),
]

def parse_markdown_file(filepath, modulo_num, modulo_titulo):
    if not os.path.exists(filepath):
        print(f"AVISO: Arquivo não encontrado: {filepath}")
        return []

    with open(filepath, "r", encoding="utf-8") as f:
        content = f.read()

    raw_lessons = re.split(r'(?=^## Aula \d+\.\d+ — )', content, flags=re.MULTILINE)
    
    lessons = []
    for raw in raw_lessons:
        raw = raw.strip()
        if not raw.startswith("## Aula"):
            continue
        
        lines = raw.split("\n")
        header = lines[0]
        match = re.match(r'## Aula (\d+\.\d+) — (.+)', header)
        if not match:
            continue
        
        lesson_id = match.group(1)
        lesson_title = match.group(2).strip()
        body = "\n".join(lines[1:])
        
        explicacao = extract_section(body, r'### Explicação Aprofundada', r'### (?:Analogia para Palco|Mitos vs\. Realidade|Pontos-Chave|Quiz)')
        analogia = extract_section(body, r'### Analogia para Palco', r'### (?:Mitos vs\. Realidade|Pontos-Chave|Quiz)')
        mitos = extract_section(body, r'### Mitos vs\. Realidade', r'### (?:Pontos-Chave|Quiz)')
        pontos_chave = extract_section(body, r'### Pontos-Chave para Memorizar', r'### Quiz')
        quiz_raw = extract_section(body, r'### Quiz de Fixação.*', r'$')
        
        quiz = parse_quiz(quiz_raw)
        
        lessons.append({
            "id": lesson_id,
            "modulo": modulo_num,
            "moduloTitulo": modulo_titulo,
            "titulo": lesson_title,
            "explicacao": markdown_to_html(explicacao),
            "analogia": markdown_to_html(analogia),
            "mitos": markdown_to_html(mitos),
            "pontosChave": markdown_to_html(pontos_chave),
            "quiz": quiz
        })
        
    return lessons

def extract_section(text, start_pattern, end_pattern):
    start_match = re.search(start_pattern, text)
    if not start_match:
        return ""
    start_idx = start_match.end()
    subtext = text[start_idx:]
    end_match = re.search(end_pattern, subtext)
    if not end_match:
        return subtext.strip()
    end_idx = end_match.start()
    return subtext[:end_idx].strip()

def parse_quiz(quiz_text):
    if not quiz_text:
        return {"pergunta": "", "alternativas": [], "gabarito": "A", "justificativa": ""}
    
    lines = quiz_text.split("\n")
    pergunta_lines = []
    alternativas = []
    gabarito = "A"
    justificativa = ""
    
    mode = "pergunta"
    for line in lines:
        line_str = line.strip()
        if line_str.startswith("- A)") or line_str.startswith("- **A)**") or line_str.startswith("A)"):
            mode = "alt"
            alt_text = re.sub(r'^[-\*\s]*A\)\s*', '', line_str).replace('**', '')
            alternativas.append({"letra": "A", "texto": format_inline(alt_text)})
        elif line_str.startswith("- B)") or line_str.startswith("- **B)**") or line_str.startswith("B)"):
            mode = "alt"
            alt_text = re.sub(r'^[-\*\s]*B\)\s*', '', line_str).replace('**', '')
            alternativas.append({"letra": "B", "texto": format_inline(alt_text)})
        elif line_str.startswith("- C)") or line_str.startswith("- **C)**") or line_str.startswith("C)"):
            mode = "alt"
            alt_text = re.sub(r'^[-\*\s]*C\)\s*', '', line_str).replace('**', '')
            alternativas.append({"letra": "C", "texto": format_inline(alt_text)})
        elif "**Gabarito:**" in line_str or "Gabarito:" in line_str:
            mode = "gabarito"
            gab_match = re.search(r'Gabarito:\*{0,2}\s*\*{0,2}([ABC])\*{0,2}\.?\s*(.*)', line_str)
            if gab_match:
                gabarito = gab_match.group(1)
                justificativa = gab_match.group(2).replace('**', '').strip()
            else:
                gab_fallback = re.search(r'([ABC])', line_str)
                if gab_fallback:
                    gabarito = gab_fallback.group(1)
                justificativa = re.sub(r'.*?([ABC])[\.\)]*\s*', '', line_str).replace('**', '').strip()
        else:
            if mode == "pergunta":
                pergunta_lines.append(line_str)
            elif mode == "alt":
                if alternativas:
                    alternativas[-1]["texto"] += " " + format_inline(line_str)
            elif mode == "gabarito":
                justificativa += " " + line_str
                
    if len(alternativas) < 3:
        letters = ["A", "B", "C"]
        existing = [a.get("letra") for a in alternativas]
        for l in letters:
            if l not in existing:
                alternativas.append({"letra": l, "texto": "Opção " + l})
                
    return {
        "pergunta": format_inline(" ".join(pergunta_lines).replace("**Pergunta:**", "").strip()),
        "alternativas": alternativas,
        "gabarito": gabarito,
        "justificativa": format_inline(justificativa.strip())
    }

def markdown_to_html(md_text):
    if not md_text:
        return ""

    lines = md_text.split("\n")
    html_lines = []
    in_table = False
    table_rows = []
    in_list = False
    list_items = []
    in_blockquote = False
    blockquote_lines = []

    def flush_blockquote():
        nonlocal in_blockquote, blockquote_lines
        if in_blockquote:
            content = " ".join(blockquote_lines)
            html_lines.append(f"<blockquote>{format_inline(content)}</blockquote>")
            blockquote_lines = []
            in_blockquote = False

    def flush_list():
        nonlocal in_list, list_items
        if in_list:
            items_html = "".join(f"<li>{item}</li>" for item in list_items)
            html_lines.append(f"<ul>{items_html}</ul>")
            list_items = []
            in_list = False

    def flush_table():
        nonlocal in_table, table_rows
        if in_table:
            if table_rows:
                header = table_rows[0]
                body_rows = table_rows[1:]
                th_html = "".join(f"<th>{format_inline(c)}</th>" for c in header)
                tr_html = "".join(
                    "<tr>" + "".join(f"<td>{format_inline(c)}</td>" for c in row) + "</tr>"
                    for row in body_rows
                )
                html_lines.append(f"<div class='tbl-wrap'><table><thead><tr>{th_html}</tr></thead><tbody>{tr_html}</tbody></table></div>")
            table_rows = []
            in_table = False

    for line in lines:
        stripped = line.strip()

        if stripped.startswith("- [ ]") or stripped.startswith("- [x]"):
            flush_blockquote()
            flush_table()
            in_list = True
            checked = "[x]" in stripped
            item_text = re.sub(r'^\-\s*\[[\sxy]\]\s*', '', stripped)
            checkbox_html = f'<input type="checkbox" disabled {"checked" if checked else ""} class="mr-2 align-middle accent-[var(--primary)]">'
            list_items.append(checkbox_html + format_inline(item_text))
            continue

        if stripped.startswith("- ") or stripped.startswith("* "):
            flush_blockquote()
            flush_table()
            in_list = True
            list_items.append(format_inline(stripped[2:].strip()))
            continue
        else:
            flush_list()

        if stripped.startswith(">"):
            flush_table()
            in_blockquote = True
            blockquote_lines.append(stripped.lstrip("> ").strip())
            continue
        else:
            flush_blockquote()

        if stripped.startswith("|") and stripped.endswith("|") and stripped.count("|") >= 2:
            cols = [c.strip() for c in stripped.split("|")[1:-1]]
            if all(re.match(r'^[\-\:\s]+$', c) for c in cols):
                continue
            in_table = True
            table_rows.append(cols)
            continue
        else:
            flush_table()

        if not stripped:
            continue

        if stripped.startswith("### "):
            html_lines.append(f"<h4>{format_inline(stripped[4:])}</h4>")
        elif stripped.startswith("## "):
            html_lines.append(f"<h3>{format_inline(stripped[3:])}</h3>")
        elif stripped.startswith("# "):
            html_lines.append(f"<h2>{format_inline(stripped[2:])}</h2>")
        elif re.match(r'^[1-9]\.\s', stripped):
            html_lines.append(f"<p class='num-item'>{format_inline(stripped)}</p>")
        else:
            html_lines.append(f"<p>{format_inline(stripped)}</p>")

    flush_list()
    flush_blockquote()
    flush_table()
    return "\n".join(html_lines)

def format_inline(text):
    if not text:
        return ""
    text = text.replace(r"R\$", "R$").replace(r"US\$", "US$")
    text = text.replace(r"\times", "×").replace(r"\cdot", "·")
    text = re.sub(r'\$x_1\$', '<i>x</i><sub>1</sub>', text)
    text = re.sub(r'\$x_2\$', '<i>x</i><sub>2</sub>', text)
    text = re.sub(r'\$w_1\$', '<i>w</i><sub>1</sub>', text)
    text = re.sub(r'\$w_2\$', '<i>w</i><sub>2</sub>', text)
    text = re.sub(r'\$b\$', '<i>b</i>', text)
    text = re.sub(r'\$([^$]+)\$', lambda m: '<code>' + re.sub(r'([a-zA-Z])_(\d)', r'\1<sub>\2</sub>', m.group(1)) + '</code>', text)
    text = re.sub(r'\*\*(.*?)\*\*', r'<strong>\1</strong>', text)
    text = re.sub(r'\*(.*?)\*', r'<em>\1</em>', text)
    text = re.sub(r'`(.*?)`', r'<code>\1</code>', text)
    return text

def main():
    os.makedirs(OUTPUT_DIR, exist_ok=True)
    
    all_lessons = []
    for mod_num, mod_title_short, mod_title_full, path in MODULOS_CONFIG:
        lessons = parse_markdown_file(path, mod_num, f"{mod_title_short} — {mod_title_full}")
        print(f"Módulo {mod_num} carregado: {len(lessons)} aulas.")
        all_lessons.extend(lessons)
        
    print(f"Total de aulas extraídas: {len(all_lessons)}")

    with open(TEMPLATE_FILE, "r", encoding="utf-8") as f:
        template_content = f.read()

    lessons_json = json.dumps(all_lessons, ensure_ascii=False)
    html_content = template_content.replace("{{lessons_json}}", lessons_json)
    
    with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
        f.write(html_content)
        
    print(f"Plataforma completa gerada com sucesso em: {OUTPUT_FILE}")

if __name__ == "__main__":
    main()
