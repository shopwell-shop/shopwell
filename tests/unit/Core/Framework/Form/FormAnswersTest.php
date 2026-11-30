<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\Framework\Form;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\Form\FormAnswers;
use Shopwell\Core\Framework\Log\Package;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(FormAnswers::class)]
class FormAnswersTest extends TestCase
{
    public function testCopyPreservesUnchangedInputsAndAppliesCurrentVisibility(): void
    {
        $previous = [
            'quantity' => ['type' => 'integer'], 'receipt' => ['type' => 'boolean'],
            'department' => ['type' => 'object', 'x-shopwell-control' => 'custom:department'],
            'category' => ['enum' => ['train', 'bus']], 'receiptNumber' => ['type' => 'string'],
            'obsolete' => ['type' => 'string'],
        ];
        $current = $previous;
        unset($current['obsolete']);
        $current['quantity']['title'] = 'Item count';
        $current['category']['enum'] = ['train'];
        $current['newField'] = ['type' => 'string'];
        $answers = '{"quantity":0,"receipt":false,"department":{"code":"HR"},"category":"bus","receiptNumber":"123","obsolete":"old"}';

        $copied = FormAnswers::copy($answers, json_encode(['properties' => $previous], \JSON_THROW_ON_ERROR), json_encode([
            'properties' => $current,
            'x-shopwell-visibility' => [['field' => 'receiptNumber', 'source' => 'receipt', 'equals' => true]],
        ], \JSON_THROW_ON_ERROR));

        static::assertEquals((object) ['quantity' => 0, 'receipt' => false, 'department' => (object) ['code' => 'HR']], $copied);
    }
}
