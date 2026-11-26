<?php declare(strict_types=1);

namespace Shopwell\Tests\Unit\Core\System\Payment\Transfer\Approval;

use PHPUnit\Framework\Attributes\CoversClass;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphJsonDecoder;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Codec\GraphSchemaValidator;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader\NodeTypeSourceDirectory;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Loader\YamlNodeTypeLoader;
use Shopwell\Core\Framework\ApprovalFlow\Graph\Type\Registry\NodeTypeRegistry;
use Shopwell\Core\Framework\Log\Package;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferAmountNodeCompiler;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferAmountNodeConfiguration;
use Shopwell\Core\System\Payment\Transfer\Approval\PaymentTransferApprovalException;
use Symfony\Component\Filesystem\Filesystem;

/**
 * @internal
 */
#[Package('framework')]
#[CoversClass(PaymentTransferAmountNodeCompiler::class)]
class PaymentTransferAmountNodeCompilerTest extends TestCase
{
    public function testTheCompiledThresholdIsAnExactInteger(): void
    {
        $configuration = $this->compiler()->compile(
            PaymentTransferAmountNodeConfiguration::TYPE,
            PaymentTransferAmountNodeConfiguration::VERSION,
            '{"currency":"CNY","threshold":100005.0}',
        );

        static::assertSame(['currency' => 'CNY', 'threshold' => 100005], $configuration->jsonSerialize());
    }

    #[DataProvider('invalidConfigurations')]
    public function testInvalidSettingsCannotBeCompiled(string $json): void
    {
        $this->expectException(PaymentTransferApprovalException::class);
        $this->compiler()->compile(PaymentTransferAmountNodeConfiguration::TYPE, PaymentTransferAmountNodeConfiguration::VERSION, $json);
    }

    public static function invalidConfigurations(): iterable
    {
        yield 'threshold has not been entered' => ['{"currency":"CNY"}'];
        yield 'fractional minor units' => ['{"currency":"CNY","threshold":1.5}'];
        yield 'exceeds the transfer limit' => ['{"currency":"CNY","threshold":10000000001}'];
        yield 'currency must be a three-letter code' => ['{"currency":"CNY\n","threshold":100}'];
    }

    private function compiler(): PaymentTransferAmountNodeCompiler
    {
        $directory = \dirname(__DIR__, 7) . '/src/Core/System/Payment/Resources/approval-flow/node-types';
        $loader = new YamlNodeTypeLoader(new Filesystem(), [new NodeTypeSourceDirectory('payment', $directory)]);

        return new PaymentTransferAmountNodeCompiler(new NodeTypeRegistry([$loader]), new GraphJsonDecoder(), new GraphSchemaValidator());
    }
}
