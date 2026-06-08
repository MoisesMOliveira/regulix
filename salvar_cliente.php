<?php
$pdo = new PDO("mysql:host=localhost;dbname=regulix;charset=utf8", "usuario", "senha");

$senhaHash = password_hash($_POST['senha'], PASSWORD_BCRYPT);

// Upload da foto
$fotoPath = null;
if (!empty($_FILES['foto']['name'])) {
    $nomeArquivo = uniqid() . "_" . basename($_FILES['foto']['name']);
    move_uploaded_file($_FILES['foto']['tmp_name'], "uploads/" . $nomeArquivo);
    $fotoPath = "uploads/" . $nomeArquivo;
}

$sql = "
INSERT INTO clientes
(nome, telefone, cpf, email, senha_hash, cep, rua, numero, bairro, cidade, foto_path, termos_aceitos)
VALUES
(:nome, :telefone, :cpf, :email, :senha, :cep, :rua, :numero, :bairro, :cidade, :foto, 1)
";

$stmt = $pdo->prepare($sql);
$stmt->execute([
    ":nome"     => $_POST['nome'],
    ":telefone" => $_POST['telefone'],
    ":cpf"      => $_POST['cpf'],
    ":email"    => $_POST['email'],
    ":senha"    => $senhaHash,
    ":cep"      => $_POST['cep'],
    ":rua"      => $_POST['rua'],
    ":numero"   => $_POST['numero'],
    ":bairro"   => $_POST['bairro'],
    ":cidade"   => $_POST['cidade'],
    ":foto"     => $fotoPath
]);

echo "Cadastro realizado com sucesso!";
