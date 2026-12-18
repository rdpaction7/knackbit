import assert from 'node:assert/strict';
import {
  BUILTIN_CERTIFICATE_TEMPLATES,
  buildCertificateReleasePayload,
  generateCertificateCode,
  isCourseProgressComplete,
  isValidCertificateIdFormat,
  normalizeCertificateCodeInput,
  normalizeCertificatePrefix,
  resolveEffectiveTemplate,
  templatePreviewToCertificate,
  validateHexColor,
} from '../certificates.ts';
import { getPageFromPathname, getVerifyCodeFromPath } from '../appRoutes.ts';
import { getSeoForPath, isPrivateNoindexPath } from '../seoMeta.ts';

// 1. Certificate code generation, custom prefix & format checks
for (let i = 0; i < 20; i += 1) {
  const code = generateCertificateCode();
  assert.ok(code.startsWith('SS-'), `Expected SS- prefix, got ${code}`);
  assert.equal(isValidCertificateIdFormat(code), true, `Expected valid ID format for ${code}`);
}
assert.equal(normalizeCertificatePrefix('  typo!  '), 'TYPO');
assert.equal(normalizeCertificatePrefix('x'), 'SS');
const customCode = generateCertificateCode('TYPO');
assert.ok(customCode.startsWith('TYPO-'), `Expected TYPO- prefix, got ${customCode}`);
assert.equal(isValidCertificateIdFormat(customCode), true);
assert.equal(isValidCertificateIdFormat('short'), false);
assert.equal(isValidCertificateIdFormat('bad/code'), false);

// 2. Input & URL normalization for verification lookup
assert.equal(normalizeCertificateCodeInput('  SS-9X7K2M4P1Q  '), 'SS-9X7K2M4P1Q');
assert.equal(
  normalizeCertificateCodeInput('https://skillswap.is-a.dev/verify/SS-9X7K2M4P1Q'),
  'SS-9X7K2M4P1Q'
);
assert.equal(
  normalizeCertificateCodeInput('/verify?id=SS-9X7K2M4P1Q'),
  'SS-9X7K2M4P1Q'
);

// 3. Routing & SEO verification constraints
assert.equal(getPageFromPathname('/verify'), 'verify');
assert.equal(getPageFromPathname('/verify/SS-ABCD1234EF'), 'verify');
assert.equal(getVerifyCodeFromPath('/verify/SS-ABCD1234EF'), 'SS-ABCD1234EF');
assert.equal(getVerifyCodeFromPath('/verify', '?id=SS-XYZ999'), 'SS-XYZ999');
assert.equal(isPrivateNoindexPath('/verify'), true);
assert.equal(isPrivateNoindexPath('/verify/SS-ABCD1234EF'), true);
assert.equal(getSeoForPath('/verify/SS-ABCD1234EF').indexable, false);

// 4. Strict completion gate
assert.equal(isCourseProgressComplete([], 3), false);
assert.equal(isCourseProgressComplete(['l1', 'l2', 'l2'], 3), false);
assert.equal(isCourseProgressComplete(['l1', 'l2', 'l3'], 3), true);
assert.equal(isCourseProgressComplete(['l1'], 0), false);

// 5. Template fallback & override resolution
const customTpl = {
  ...BUILTIN_CERTIFICATE_TEMPLATES[1],
  id: 'custom-tpl-1',
  isDefault: false,
  active: true,
};
assert.equal(resolveEffectiveTemplate([], undefined).id, BUILTIN_CERTIFICATE_TEMPLATES[0].id);
assert.equal(
  resolveEffectiveTemplate([BUILTIN_CERTIFICATE_TEMPLATES[0], customTpl], 'custom-tpl-1').id,
  'custom-tpl-1'
);

// 6. Hex color validation
assert.equal(validateHexColor('#1A2B3C', '#8C6239'), '#1A2B3C');
assert.equal(validateHexColor('not-a-color', '#8C6239'), '#8C6239');

// 7. GitHub Release certificate payload integrity (no PII, valid verifyUrl)
const sampleCert = templatePreviewToCertificate(BUILTIN_CERTIFICATE_TEMPLATES[0], {
  id: 'TYPO-12345678',
  certificateCode: 'TYPO-12345678',
  courseTitle: 'Editorial Grid Systems',
  courseCategory: 'Design',
  creatorId: 'creator_1',
});
const releasePayload = buildCertificateReleasePayload(sampleCert);
assert.equal(releasePayload.certificateCode, 'TYPO-12345678');
assert.equal(releasePayload.courseTitle, 'Editorial Grid Systems');
assert.equal(releasePayload.courseCategory, 'Design');
assert.equal(releasePayload.creatorId, 'creator_1');
assert.equal(releasePayload.verifyUrl, 'https://skillswap.is-a.dev/verify/TYPO-12345678');
assert.equal('email' in releasePayload, false);

console.log('certificates.test.ts: all assertions passed');
