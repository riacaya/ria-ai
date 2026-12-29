/**
 * UI Test Suite untuk Ria AI Chatroom
 * Memvalidasi perubahan UI pada chat.html, chat.css, dan chat.js
 */

const fs = require('fs');
const path = require('path');

describe('UI Validation Tests', () => {
  
  describe('HTML Structure', () => {
    let htmlContent;
    
    beforeAll(() => {
      htmlContent = fs.readFileSync(
        path.join(__dirname, '../public/chat.html'),
        'utf-8'
      );
    });

    test('chat.html harus ada dan tidak kosong', () => {
      expect(htmlContent).toBeTruthy();
      expect(htmlContent.length).toBeGreaterThan(0);
    });

    test('harus memiliki textarea untuk input chat', () => {
      expect(htmlContent).toMatch(/<textarea[^>]*id=["']messageInput["']/);
    });

    test('harus memiliki tombol kirim', () => {
      expect(htmlContent).toMatch(/<button[^>]*id=["']sendBtn["']/);
    });

    test('harus memiliki container untuk messages', () => {
      expect(htmlContent).toMatch(/<div[^>]*id=["']messages["']/);
    });

    test('harus memiliki tombol settings', () => {
      expect(htmlContent).toMatch(/<button[^>]*id=["']settingsBtn["']/);
    });

    test('harus memiliki tombol clear history', () => {
      expect(htmlContent).toMatch(/<button[^>]*id=["']clearBtn["']/);
    });
  });

  describe('CSS Validation', () => {
    let cssContent;
    
    beforeAll(() => {
      cssContent = fs.readFileSync(
        path.join(__dirname, '../public/chat.css'),
        'utf-8'
      );
    });

    test('chat.css harus ada dan tidak kosong', () => {
      expect(cssContent).toBeTruthy();
      expect(cssContent.length).toBeGreaterThan(0);
    });

    test('harus memiliki style untuk textarea', () => {
      expect(cssContent).toMatch(/textarea\s*\{/);
    });

    test('CSS harus memiliki word-wrap atau overflow-wrap untuk textarea', () => {
      // Check if any textarea block has word-wrap or overflow-wrap
      const textareaBlocks = cssContent.match(/textarea[^{]*\{[^}]+\}/g) || [];
      const hasWordWrap = textareaBlocks.some(block => 
        /word-wrap|overflow-wrap/.test(block)
      );
      expect(hasWordWrap).toBe(true);
    });

    test('harus memiliki style untuk .danger-btn', () => {
      expect(cssContent).toMatch(/\.danger-btn\s*\{/);
    });

    test('.danger-btn harus memiliki text-align center', () => {
      const dangerBtnMatch = cssContent.match(/\.danger-btn\s*\{([^}]+)\}/);
      expect(dangerBtnMatch).toBeTruthy();
      expect(dangerBtnMatch[1]).toMatch(/text-align:\s*center/);
    });

    test('harus memiliki style untuk .proc-item-body', () => {
      expect(cssContent).toMatch(/\.proc-item-body/);
    });

    test('CSS harus valid (balanced braces)', () => {
      const openBraces = (cssContent.match(/\{/g) || []).length;
      const closeBraces = (cssContent.match(/\}/g) || []).length;
      expect(openBraces).toBe(closeBraces);
    });
  });

  describe('JavaScript Validation', () => {
    let jsContent;
    
    beforeAll(() => {
      jsContent = fs.readFileSync(
        path.join(__dirname, '../public/chat.js'),
        'utf-8'
      );
    });

    test('chat.js harus ada dan tidak kosong', () => {
      expect(jsContent).toBeTruthy();
      expect(jsContent.length).toBeGreaterThan(0);
    });

    test('harus memiliki fungsi describeToolAction untuk deskripsi tool', () => {
      expect(jsContent).toMatch(/function\s+describeToolAction|const\s+describeToolAction/);
    });

    test('harus memiliki TOOL_DESCRIPTIONS untuk mapping tool', () => {
      expect(jsContent).toMatch(/TOOL_DESCRIPTIONS/);
    });

    test('harus memiliki event listener untuk clearBtn', () => {
      expect(jsContent).toMatch(/clearBtn.*addEventListener|addEventListener.*clearBtn/);
    });

    test('harus memiliki event listener untuk sendBtn', () => {
      expect(jsContent).toMatch(/sendBtn.*addEventListener|addEventListener.*sendBtn/);
    });

    test('harus memiliki fungsi untuk render process items', () => {
      expect(jsContent).toMatch(/renderProcessItem|renderMessageContent/);
    });
  });

  describe('Integration Tests', () => {
    test('HTML harus me-load chat.css', () => {
      const htmlContent = fs.readFileSync(
        path.join(__dirname, '../public/chat.html'),
        'utf-8'
      );
      expect(htmlContent).toMatch(/<link[^>]*href=["']chat\.css(\?[^"']*)?["']/);
    });

    test('HTML harus me-load chat.js', () => {
      const htmlContent = fs.readFileSync(
        path.join(__dirname, '../public/chat.html'),
        'utf-8'
      );
      expect(htmlContent).toMatch(/<script[^>]*src=["']chat\.js(\?[^"']*)?["']/);
    });
  });
});
