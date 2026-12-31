import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const productsPath = path.join(rootDir, 'src', 'data', 'products.ts');
const siteConfigPath = path.join(rootDir, 'src', 'config', 'site.ts');
const policiesSourcePath = path.join(rootDir, 'src', 'content', 'policies', 'policies.json');
const generatedDir = path.join(rootDir, 'server', 'generated');

const allowedSpecLabels = new Set([
  'Processor',
  'Generation',
  'Memory',
  'RAM',
  'Storage',
  'Display',
  'Graphics',
  'Touchscreen',
  'Condition',
  'Screen Size',
  'Resolution',
  'Brightness',
  'Connectivity',
  'Print Speed',
  'Capacity',
  'Battery',
  'Operating System',
  'Licence Duration',
  'Device Coverage'
]);

const unusableSpecValue = /^(?:-|n\/?a|none|null|undefined|not specified|unknown)$/i;

/**
 * Evaluates pure JS literal AST expressions without running arbitrary code or Vite env lookups.
 */
function evaluateStaticAst(node, sourceFile, contextLabel) {
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isTypeAssertionExpression(node)) {
    return evaluateStaticAst(node.expression, sourceFile, contextLabel);
  }
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    return node.text;
  }
  if (ts.isNumericLiteral(node)) {
    return Number(node.text);
  }
  if (node.kind === ts.SyntaxKind.TrueKeyword) {
    return true;
  }
  if (node.kind === ts.SyntaxKind.FalseKeyword) {
    return false;
  }
  if (node.kind === ts.SyntaxKind.NullKeyword) {
    return null;
  }
  if (ts.isPrefixUnaryExpression(node) && node.operator === ts.SyntaxKind.MinusToken) {
    const value = evaluateStaticAst(node.operand, sourceFile, contextLabel);
    assert(typeof value === 'number', `Expected numeric operand in ${contextLabel}`);
    return -value;
  }
  if (ts.isArrayLiteralExpression(node)) {
    return node.elements.map((element) => {
      assert(!ts.isSpreadElement(element), `Spread element not allowed in ${contextLabel}`);
      return evaluateStaticAst(element, sourceFile, contextLabel);
    });
  }
  if (ts.isObjectLiteralExpression(node)) {
    const obj = {};
    for (const prop of node.properties) {
      assert(ts.isPropertyAssignment(prop), `Unsupported object property in ${contextLabel}`);
      let key;
      if (ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) || ts.isNumericLiteral(prop.name)) {
        key = prop.name.text;
      } else {
        throw new Error(`Unsupported computed property key in ${contextLabel}`);
      }
      obj[key] = evaluateStaticAst(prop.initializer, sourceFile, contextLabel);
    }
    return obj;
  }
  const snippet = node.getText(sourceFile).slice(0, 80);
  throw new Error(`Unsupported non-literal expression in ${contextLabel}: ${snippet}`);
}

function findVariableInitializer(sourceFile, variableName) {
  for (const stmt of sourceFile.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.name.text === variableName && decl.initializer) {
          return decl.initializer;
        }
      }
    }
  }
  return undefined;
}

function getConditionLabel(condition) {
  return condition === 'Refurbished' ? 'Ex-UK Grade A Refurbished' : String(condition ?? '').trim();
}

function extractSpecsSummary(specs, condition) {
  const entries = [];
  const seenLabels = new Set();

  if (Array.isArray(specs)) {
    for (const rawSpec of specs) {
      if (!rawSpec || typeof rawSpec.label !== 'string' || typeof rawSpec.value !== 'string') continue;
      if (!allowedSpecLabels.has(rawSpec.label)) continue;
      const label = rawSpec.label === 'Memory' ? 'RAM' : rawSpec.label;
      const value = rawSpec.value.trim();
      if (!value || unusableSpecValue.test(value) || seenLabels.has(label)) continue;
      seenLabels.add(label);
      entries.push(`${label}: ${value}`);
      if (entries.length >= 8) break;
    }
  }

  if (!seenLabels.has('Condition') && condition) {
    entries.push(`Condition: ${getConditionLabel(condition)}`);
  }

  return entries;
}

function sortObjectKeysDeep(value) {
  if (Array.isArray(value)) {
    return value.map(sortObjectKeysDeep);
  }
  if (value && typeof value === 'object') {
    const out = {};
    for (const key of Object.keys(value).sort()) {
      out[key] = sortObjectKeysDeep(value[key]);
    }
    return out;
  }
  return value;
}

function sha256Hex(payload) {
  return createHash('sha256').update(JSON.stringify(sortObjectKeysDeep(payload))).digest('hex');
}

function extractSiteStaticFields(siteSource) {
  const sourceFile = ts.createSourceFile(siteConfigPath, siteSource, ts.ScriptTarget.Latest, true);
  const initializer = findVariableInitializer(sourceFile, 'siteConfig');
  assert(initializer, 'Could not locate siteConfig in src/config/site.ts');
  const expr = ts.isAsExpression(initializer) ? initializer.expression : initializer;
  assert(ts.isObjectLiteralExpression(expr), 'siteConfig must be an object literal');

  const picked = {};
  const allowedKeys = new Set(['name', 'shortName', 'siteUrl', 'marketingUrl', 'whatsappNumber', 'phone', 'email', 'address', 'openingHours', 'directionsUrl']);
  for (const prop of expr.properties) {
    if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
    if (!allowedKeys.has(prop.name.text)) continue;
    picked[prop.name.text] = evaluateStaticAst(prop.initializer, sourceFile, `siteConfig.${prop.name.text}`);
  }
  return picked;
}

export async function buildCommerceIndexes({ write = true } = {}) {
  const [productsSource, siteSource, policiesRaw] = await Promise.all([
    readFile(productsPath, 'utf8'),
    readFile(siteConfigPath, 'utf8'),
    readFile(policiesSourcePath, 'utf8')
  ]);

  const sourceFile = ts.createSourceFile(productsPath, productsSource, ts.ScriptTarget.Latest, true);
  const categoriesExpr = findVariableInitializer(sourceFile, 'productCategories');
  const productsExpr = findVariableInitializer(sourceFile, 'catalogProducts');

  assert(categoriesExpr, 'Missing productCategories in src/data/products.ts');
  assert(productsExpr, 'Missing catalogProducts in src/data/products.ts');

  const rawCategories = evaluateStaticAst(categoriesExpr, sourceFile, 'productCategories');
  const rawProducts = evaluateStaticAst(productsExpr, sourceFile, 'catalogProducts');

  assert(Array.isArray(rawCategories) && rawCategories.length > 0, 'productCategories must be a non-empty array');
  assert(Array.isArray(rawProducts) && rawProducts.length > 0, 'catalogProducts must be a non-empty array');

  const categories = rawCategories
    .map((category) => {
      assert(typeof category.slug === 'string' && category.slug.trim(), 'Category missing slug');
      assert(typeof category.label === 'string' && category.label.trim(), `Category ${category.slug} missing label`);
      return {
        slug: category.slug.trim(),
        label: category.label.trim(),
        eyebrow: typeof category.eyebrow === 'string' ? category.eyebrow.trim() : '',
        description: typeof category.description === 'string' ? category.description.trim() : ''
      };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));

  const categorySlugs = new Set(categories.map((item) => item.slug));
  const seenIds = new Set();
  const seenSlugs = new Set();

  const products = rawProducts
    .map((product) => {
      assert(typeof product.id === 'string' && product.id.trim(), 'Product missing id');
      assert(typeof product.slug === 'string' && product.slug.trim(), `Product ${product.id} missing slug`);
      assert(typeof product.name === 'string' && product.name.trim(), `Product ${product.slug} missing name`);
      assert(typeof product.category === 'string' && categorySlugs.has(product.category), `Unknown category on ${product.slug}: ${product.category}`);
      assert(product.price && product.price.currency === 'KES', `Unsupported currency on ${product.slug}: ${product.price?.currency}`);
      assert(Number.isInteger(product.price.amount) && product.price.amount > 0, `Invalid positive integer KES price on ${product.slug}: ${product.price?.amount}`);
      assert(typeof product.condition === 'string' && product.condition.trim(), `Product ${product.slug} missing condition`);
      assert(typeof product.warranty === 'string' && product.warranty.trim(), `Product ${product.slug} missing warranty`);
      assert(typeof product.inStock === 'boolean', `Product ${product.slug} missing boolean inStock`);

      const id = product.id.trim();
      const slug = product.slug.trim();
      assert(!seenIds.has(id), `Duplicate product id: ${id}`);
      assert(!seenSlugs.has(slug), `Duplicate product slug: ${slug}`);
      seenIds.add(id);
      seenSlugs.add(slug);

      const compareAtAmount = product.price.compareAtAmount;
      const compareAtKes =
        Number.isInteger(compareAtAmount) && compareAtAmount > product.price.amount ? compareAtAmount : null;

      return {
        id,
        slug,
        name: product.name.trim(),
        brand: typeof product.brand === 'string' && product.brand.trim() ? product.brand.trim() : null,
        category: product.category.trim(),
        priceKes: product.price.amount,
        compareAtKes,
        condition: product.condition.trim(),
        conditionLabel: getConditionLabel(product.condition.trim()),
        warranty: product.warranty.trim(),
        inStock: product.inStock,
        featured: Boolean(product.featured),
        availabilityNote: typeof product.availabilityNote === 'string' ? product.availabilityNote.trim() : '',
        highlights: Array.isArray(product.highlights)
          ? product.highlights.filter((item) => typeof item === 'string' && item.trim().length > 0).map((item) => item.trim()).slice(0, 6)
          : [],
        specsSummary: extractSpecsSummary(product.specs, product.condition)
      };
    })
    .sort((a, b) => a.slug.localeCompare(b.slug));

  const catalogCore = {
    schemaVersion: 1,
    currency: 'KES',
    productCount: products.length,
    categories,
    products
  };
  const catalogDigest = sha256Hex(catalogCore);
  const catalogIndex = {
    ...catalogCore,
    catalogDigest
  };

  const policiesJson = JSON.parse(policiesRaw);
  assert(Array.isArray(policiesJson.sections) && policiesJson.sections.length > 0, 'policies.json missing sections');
  const storeInfo = extractSiteStaticFields(siteSource);
  const policyCore = {
    schemaVersion: 1,
    store: storeInfo,
    sections: policiesJson.sections
  };
  const policyDigest = sha256Hex(policyCore);
  const policyIndex = {
    ...policyCore,
    policyDigest
  };

  if (write) {
    await mkdir(generatedDir, { recursive: true });
    const photos = await readdir(path.join(rootDir, 'public/product-images'), { recursive: true, withFileTypes: true });
    const keys = photos.filter(file => file.isFile() && file.name.endsWith('.webp'))
      .map(file => path.relative(path.join(rootDir, 'public/product-images'), path.join(file.parentPath, file.name)).split(path.sep).join('/'))
      .sort();
    await writeFile(path.join(generatedDir, 'shop-photos.mjs'), `export const shopPhotos = new Set(${JSON.stringify(keys)});\n`);
    // Pages' bundled Wrangler cannot parse JSON import attributes. Node ESM
    // requires them, so emit a portable ESM entry point for both runtimes.
    await Promise.all([
      writeFile(path.join(generatedDir, 'chat-data.mjs'),
        `export const catalogIndexRaw = ${JSON.stringify(catalogIndex)};\nexport const policyIndexRaw = ${JSON.stringify(policyIndex)};\n`, 'utf8'),
      writeFile(path.join(generatedDir, 'catalog-index.json'), `${JSON.stringify(catalogIndex, null, 2)}\n`, 'utf8'),
      writeFile(path.join(generatedDir, 'policy-index.json'), `${JSON.stringify(policyIndex, null, 2)}\n`, 'utf8')
    ]);
  }

  return { catalogIndex, policyIndex };
}

const isEntrypoint = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isEntrypoint) {
  const { catalogIndex, policyIndex } = await buildCommerceIndexes({ write: true });
  console.log(
    `Generated commerce index: ${catalogIndex.productCount} products (${catalogIndex.catalogDigest.slice(0, 12)}) and ${policyIndex.sections.length} policy sections (${policyIndex.policyDigest.slice(0, 12)}).`
  );
}
