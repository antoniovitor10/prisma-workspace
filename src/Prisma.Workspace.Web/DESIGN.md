---
name: Prisma WorkSpace D68
description: Identidade existente da SPA, extraída dos tokens e controles implementados.
colors:
  brand: "#2563EB"
  brand-control: "#1D4ED8"
  violet: "#7C3AED"
  cyan: "#06B6D4"
  magenta: "#DB2777"
  orange: "#F97316"
  light-bg: "#F6F7FB"
  light-surface: "#FFFFFF"
  light-text: "#0F172A"
  light-muted: "#475569"
  light-border: "#E5E8F0"
  dark-bg: "#070B17"
  dark-surface: "#0E1424"
  dark-text: "#F8FAFC"
  dark-muted: "#CBD5E1"
typography:
  body:
    fontFamily: "'Inter', system-ui, sans-serif"
    fontSize: "1rem"
    fontWeight: 400
  title:
    fontFamily: "'Inter', system-ui, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 700
rounded:
  sm: "6px"
  md: "10px"
  lg: "14px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.brand-control}"
    textColor: "{colors.light-surface}"
    rounded: "{rounded.md}"
---

# Prisma WorkSpace D68

## Overview

Registro da identidade existente, sem proposta de novo estilo. Fonte normativa de
implementação: src/styles/theme.ts; autoridade de produto: ADR-0068 em docs/decisoes/.
O espectro Prisma identifica a marca. Controles funcionais usam cores acessíveis,
superfícies do tema, hierarquia de leitura e linguagem direta.

## Colors

O espectro reúne violeta, azul, cyan, magenta e laranja. O azul de controles é
brandControlBackground; textos de ação usam brandAccessible, que varia por tema.
Fundos, bordas e texto devem vir do tema, preservando as variantes clara e escura.
Valores desta frontmatter descrevem tokens existentes; não substituem o objeto AppTheme.

## Typography

Inter é a família de interface, com fallback de sistema. A escala existente usa
12, 14, 16, 18, 24 e 32px. Instrument Serif continua disponível no tema para as
superfícies que já o usam. Textos e identificadores longos quebram linha.

## Layout

Espaçamento deriva da escala de 4px, com controles agrupados por finalidade.
Administração mantém poucos campos principais e detalhes expansíveis.

## Elevation & Depth

A interface usa separação por bordas e superfícies. Não introduzir materiais simulados ou sombras novas como identidade.

## Shapes

Controles usam radius.md; painéis no desktop usam radius.lg. Campos mantêm foco visível.

## Components

A ação principal usa azul e texto branco; ações secundárias usam a superfície e
borda do tema. Ações textuais têm sublinhado e foco visível. Estados de carregamento,
erro, falta de login e indisponibilidade devem indicar uma ação possível.

## Do's and Don'ts

- Reutilizar tokens D68 e respeitar tema claro/escuro, contraste e teclado.
- Não introduzir ícones, emojis, bibliotecas ou identidade visual novos.
- Não copiar recursos externos sem contrato aprovado.
