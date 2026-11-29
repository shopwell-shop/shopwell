<?php declare(strict_types=1);

namespace Shopwell\Tests\Integration\Core\Framework\Form;

use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\Framework\Test\TestCaseBase\AdminFunctionalTestBehaviour;
use Shopwell\Core\Framework\Uuid\Uuid;

/**
 * @internal
 */
#[Package('framework')]
class FormDesignControllerTest extends TestCase
{
    use AdminFunctionalTestBehaviour;

    public function testEditorCanSaveAndReopenButNeedsPublishPermission(): void
    {
        $browser = $this->getBrowser(permissions: ['form_draft:read', 'form_design:edit']);
        $browser->request('GET', '/api/_action/form-design/catalog');
        static::assertSame(200, $browser->getResponse()->getStatusCode());
        $catalog = json_decode((string) $browser->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertSame('sw-form-design.groups.selection', $catalog['palette']['multiChoice']['groupSnippet']);
        static::assertStringEndsWith('/form-multi-choice.svg', $catalog['palette']['multiChoice']['illustration']);
        static::assertSame('sw-form-design.groups.input', $catalog['palette']['integer']['groupSnippet']);
        static::assertStringEndsWith('/form-integer.svg', $catalog['palette']['integer']['illustration']);
        $design = ['name' => 'My transfer', 'rows' => $catalog['templates'][0]['rows']];
        $design['rows'][1][0]['width'] = 2;
        $design['rows'][1][] = ['key' => 'paymentDate', 'kind' => 'date', 'label' => 'Payment date', 'required' => false, 'stacked' => true];
        $id = Uuid::randomHex();
        $path = '/api/_action/form-design/' . $id;
        $browser->jsonRequest('PUT', $path . '/0', $design);
        static::assertSame(200, $browser->getResponse()->getStatusCode());
        $browser->request('GET', '/api/form-draft/' . $id, server: ['HTTP_ACCEPT' => 'application/json']);
        static::assertSame(200, $browser->getResponse()->getStatusCode());
        $draft = json_decode((string) $browser->getResponse()->getContent(), true, flags: \JSON_THROW_ON_ERROR);
        static::assertEquals($design, $draft['data']['design']);
        $browser->jsonRequest('PUT', $path . '/0', $design);
        static::assertSame(409, $browser->getResponse()->getStatusCode());
        $browser->jsonRequest('POST', $path . '/1/publish');
        static::assertSame(403, $browser->getResponse()->getStatusCode());

        $this->resetBrowser();
        $publisher = $this->getBrowser(permissions: ['form_draft:read', 'form_design:publish']);
        $publisher->jsonRequest('POST', $path . '/1/publish');
        static::assertSame(200, $publisher->getResponse()->getStatusCode());
        $publisher->jsonRequest('PUT', $path . '/1', $design);
        static::assertSame(403, $publisher->getResponse()->getStatusCode());
    }
}
